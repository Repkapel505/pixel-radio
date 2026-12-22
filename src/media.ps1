# Мост к медиасессиям Windows (то же, что показывает панелька громкости).
# Наружу: одна строка JSON на каждое изменение.
# Обложки идут отдельной строкой {"cover": ...}, они тяжёлые.
# Внутрь (stdin): "<команда> <id приложения>", для громкости "volume:0.45 <id приложения>".
$ErrorActionPreference = 'Stop'
$utf8 = New-Object System.Text.UTF8Encoding($false)
$out = New-Object System.IO.StreamWriter([Console]::OpenStandardOutput(), $utf8)
$out.AutoFlush = $true
$in = New-Object System.IO.StreamReader([Console]::OpenStandardInput(), $utf8)

Add-Type -AssemblyName System.Runtime.WindowsRuntime
Add-Type -TypeDefinition ([System.IO.File]::ReadAllText("$PSScriptRoot\volume.cs")) # громкость приложений
$null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
})[0]

# WinRT отвечает асинхронно, а нам нужен готовый результат: ждём не дольше 3 секунд
function Wait-Op($op, $type) {
  $task = $asTask.MakeGenericMethod($type).Invoke($null, @($op))
  if (-not $task.Wait(3000)) { throw 'timeout' }
  $task.Result
}

$propsType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties]
$managerType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]
$manager = Wait-Op ($managerType::RequestAsync()) $managerType

# ---------- Обложки ----------
$streamType = [Windows.Storage.Streams.IRandomAccessStreamWithContentType, Windows.Storage.Streams, ContentType = WindowsRuntime]
$asStream = [System.IO.WindowsRuntimeStreamExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsStreamForRead' -and $_.GetParameters().Count -eq 1 }
$covers = @{} # id -> трек, сколько раз проверяли, что отправили

function Read-Cover($props) {
  if ($null -eq $props.Thumbnail) { return '' }
  $source = Wait-Op ($props.Thumbnail.OpenReadAsync()) $streamType
  $memory = New-Object System.IO.MemoryStream
  $stream = $asStream.Invoke($null, @($source))
  try { $stream.CopyTo($memory) } finally { $stream.Dispose() }
  [Convert]::ToBase64String($memory.ToArray())
}

# Плеер часто отдаёт новое название раньше новой картинки, поэтому после смены трека проверяем несколько раз
function Update-Cover($id, $props) {
  $track = "$($props.Title)|$($props.Artist)"
  $c = $covers[$id]
  if ($null -eq $c) { $c = @{ track = $null; checks = 0; sent = '' }; $covers[$id] = $c }
  if ($c.track -ne $track) { $c.track = $track; $c.checks = 0 }
  if ($c.checks -ge 6) { return }
  $c.checks++
  try { $image = Read-Cover $props } catch { return }
  if ($image -ceq $c.sent) { return }
  $c.sent = $image
  $out.WriteLine((ConvertTo-Json -InputObject @{ cover = @{ id = $id; image = $image } } -Compress))
}

$last = ''
$pending = $in.ReadLineAsync()
$tick = 0
while ($true) {
  if ($pending.IsCompleted) {
    $line = $pending.Result
    if ($null -eq $line) { break } # радио закрыли: выходим вместе с ним
    $command, $id = $line -split ' ', 2
    foreach ($s in $manager.GetSessions()) {
      if ($s.SourceAppUserModelId -ne $id) { continue }
      try {
        switch -Wildcard ($command) {
          'volume:*' { [AppVolume]::Set($id, [float]::Parse($command.Substring(7), [cultureinfo]::InvariantCulture)) }
          'toggle' { $null = Wait-Op ($s.TryTogglePlayPauseAsync()) ([bool]) }
          'pause' { $null = Wait-Op ($s.TryPauseAsync()) ([bool]) }
          'next' { $null = Wait-Op ($s.TrySkipNextAsync()) ([bool]) }
          'prev' { $null = Wait-Op ($s.TrySkipPreviousAsync()) ([bool]) }
        }
      } catch {}
      break
    }
    $pending = $in.ReadLineAsync()
    $tick = 0
  }

  if ($tick % 8 -eq 0) {
    $list = @()
    foreach ($s in $manager.GetSessions()) {
      try {
        $p = Wait-Op ($s.TryGetMediaPropertiesAsync()) $propsType
        $t = $s.GetTimelineProperties()
        $list += @{
          id       = $s.SourceAppUserModelId
          title    = "$($p.Title)"
          artist   = "$($p.Artist)"
          playing  = ("$($s.GetPlaybackInfo().PlaybackStatus)" -eq 'Playing')
          position = $t.Position.TotalSeconds
          duration = $t.EndTime.TotalSeconds
          volume   = [AppVolume]::Get($s.SourceAppUserModelId)
          updated  = $t.LastUpdatedTime.ToUnixTimeMilliseconds()
        }
        Update-Cover $s.SourceAppUserModelId $p
      } catch {} # сессия могла закрыться прямо во время опроса
    }
    $json = ConvertTo-Json -InputObject @($list) -Compress
    if ($json -ne $last) { $out.WriteLine($json); $last = $json }
  }
  $tick++
  Start-Sleep -Milliseconds 100
}
