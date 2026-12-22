// Мост между радио и Windows: что играет, обложки, управление. Маленький exe вместо PowerShell.
// Наружу: строки JSON. Массив = сессии, {"cover":...} = обложка, {"engine":true} = запущен ли Wallpaper Engine.
// Внутрь (stdin): "<команда> <id приложения>", для громкости "volume:0.45 <id приложения>".
// Собирается компилятором из самой Windows: npm run helper
using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading;
using Windows.Foundation;
using Windows.Media.Control;
using Windows.Storage.Streams;
using Manager = Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager;
using Session = Windows.Media.Control.GlobalSystemMediaTransportControlsSession;
using Props = Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties;

static class Helper {
  const int PollMs = 800;
  const int CoverChecks = 6; // новая картинка часто приходит позже нового названия, поэтому проверяем несколько раз

  class Cover { public string Track; public int Checks; public string Sent = ""; }

  static readonly Dictionary<string, Cover> covers = new Dictionary<string, Cover>();
  static readonly StreamWriter output = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)) { AutoFlush = true };

  // Ответа Windows ждём не дольше трёх секунд
  static T Wait<T>(IAsyncOperation<T> operation) {
    var clock = Stopwatch.StartNew();
    while (operation.Status == AsyncStatus.Started) {
      if (clock.ElapsedMilliseconds > 3000) throw new TimeoutException();
      Thread.Sleep(5);
    }
    return operation.GetResults();
  }

  static string Quote(string text) {
    var json = new StringBuilder("\"");
    foreach (char c in text ?? "") {
      if (c == '"' || c == '\\') json.Append('\\').Append(c);
      else if (c < ' ' || char.IsSurrogate(c) || c == '\u2028' || c == '\u2029') json.Append("\\u").Append(((int)c).ToString("x4"));
      else json.Append(c);
    }
    return json.Append('"').ToString();
  }

  static string Number(double value) { return value.ToString("0.###", CultureInfo.InvariantCulture); }

  static string Describe(Session session, Props props) {
    var time = session.GetTimelineProperties();
    bool playing = session.GetPlaybackInfo().PlaybackStatus == GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing;
    string id = session.SourceAppUserModelId;
    return "{\"id\":" + Quote(id)
      + ",\"title\":" + Quote(props.Title)
      + ",\"artist\":" + Quote(props.Artist)
      + ",\"playing\":" + (playing ? "true" : "false")
      + ",\"position\":" + Number(time.Position.TotalSeconds)
      + ",\"duration\":" + Number(time.EndTime.TotalSeconds)
      + ",\"volume\":" + Number(AppVolume.Get(id))
      + ",\"updated\":" + time.LastUpdatedTime.ToUnixTimeMilliseconds() + "}";
  }

  static string ReadCover(Props props) {
    if (props.Thumbnail == null) return "";
    using (var source = Wait(props.Thumbnail.OpenReadAsync()))
    using (var reader = new DataReader(source.GetInputStreamAt(0))) {
      var bytes = new byte[Wait(reader.LoadAsync((uint)source.Size))];
      reader.ReadBytes(bytes);
      return Convert.ToBase64String(bytes);
    }
  }

  static void UpdateCover(string id, Props props) {
    Cover cover;
    if (!covers.TryGetValue(id, out cover)) covers[id] = cover = new Cover();
    string track = props.Title + "|" + props.Artist;
    if (cover.Track != track) { cover.Track = track; cover.Checks = 0; }
    if (cover.Checks >= CoverChecks) return;
    cover.Checks++;
    string image = ReadCover(props);
    if (image == cover.Sent) return;
    cover.Sent = image;
    output.WriteLine("{\"cover\":{\"id\":" + Quote(id) + ",\"image\":\"" + image + "\"}}");
  }

  static void Run(Manager manager, string line) {
    var parts = line.Split(new[] { ' ' }, 2);
    if (parts.Length < 2) return;
    string command = parts[0], id = parts[1];
    var session = manager.GetSessions().FirstOrDefault(s => s.SourceAppUserModelId == id);
    if (session == null) return;
    if (command.StartsWith("volume:")) AppVolume.Set(id, float.Parse(command.Substring(7), CultureInfo.InvariantCulture));
    else if (command == "toggle") Wait(session.TryTogglePlayPauseAsync());
    else if (command == "pause") Wait(session.TryPauseAsync());
    else if (command == "next") Wait(session.TrySkipNextAsync());
    else if (command == "prev") Wait(session.TrySkipPreviousAsync());
  }

  static bool EngineRuns() {
    return Process.GetProcessesByName("wallpaper64").Length + Process.GetProcessesByName("wallpaper32").Length > 0;
  }

  static void Poll(Manager manager, ref string last) {
    var list = new List<string>();
    foreach (var session in manager.GetSessions()) {
      try {
        var props = Wait(session.TryGetMediaPropertiesAsync());
        list.Add(Describe(session, props));
        UpdateCover(session.SourceAppUserModelId, props);
      } catch { } // плеер мог закрыться прямо во время опроса
    }
    string json = "[" + string.Join(",", list) + "]";
    if (json == last) return;
    output.WriteLine(json);
    last = json;
  }

  static int Main() {
    var commands = new BlockingCollection<string>();
    var input = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false));
    new Thread(() => {
      string line;
      while ((line = input.ReadLine()) != null) commands.Add(line);
      commands.CompleteAdding(); // радио закрыли: доделываем команды и выходим
    }) { IsBackground = true }.Start();

    var manager = Wait(Manager.RequestAsync());
    string last = "";
    bool? engine = null;
    while (!commands.IsCompleted) {
      try {
        bool runs = EngineRuns();
        if (runs != engine) { engine = runs; output.WriteLine("{\"engine\":" + (runs ? "true" : "false") + "}"); }
        Poll(manager, ref last);
        // Ждём команду, а не спим: на кнопки радио отвечает сразу
        string line;
        int wait = PollMs;
        while (commands.TryTake(out line, wait)) {
          try { Run(manager, line); } catch { }
          wait = 60;
        }
      } catch (IOException) { return 0; } // радио пропало, писать некому
    }
    return 0;
  }
}
