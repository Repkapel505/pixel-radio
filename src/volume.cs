// Громкость отдельного приложения: те же ползунки, что в микшере Windows (Core Audio).
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;

[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class DeviceEnumerator {}

[ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator {
  int EnumAudioEndpoints(int flow, int mask, out IntPtr devices);
  [PreserveSig] int GetDefaultAudioEndpoint(int flow, int role, out IMMDevice device);
}
[ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice {
  [PreserveSig] int Activate(ref Guid iid, int context, IntPtr parameters, [MarshalAs(UnmanagedType.IUnknown)] out object result);
}
[ComImport, Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioSessionManager2 {
  int GetAudioSessionControl(IntPtr id, int flags, out IntPtr control);
  int GetSimpleAudioVolume(IntPtr id, int flags, out IntPtr volume);
  [PreserveSig] int GetSessionEnumerator(out IAudioSessionEnumerator sessions);
}
[ComImport, Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioSessionEnumerator {
  [PreserveSig] int GetCount(out int count);
  [PreserveSig] int GetSession(int index, [MarshalAs(UnmanagedType.IUnknown)] out object session);
}
[ComImport, Guid("BFB7FF88-7239-4FC9-8FA2-07C950BE9C6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioSessionControl2 {
  // Порядок методов задан Windows, пропускать нельзя, даже если не нужны
  [PreserveSig] int GetState(out int state);
  int GetDisplayName(out IntPtr name);
  int SetDisplayName(IntPtr name, IntPtr context);
  int GetIconPath(out IntPtr path);
  int SetIconPath(IntPtr path, IntPtr context);
  int GetGroupingParam(out Guid group);
  int SetGroupingParam(IntPtr group, IntPtr context);
  int RegisterAudioSessionNotification(IntPtr client);
  int UnregisterAudioSessionNotification(IntPtr client);
  int GetSessionIdentifier(out IntPtr id);
  int GetSessionInstanceIdentifier(out IntPtr id);
  [PreserveSig] int GetProcessId(out uint pid);
}
[ComImport, Guid("87CE5498-68D6-44E5-9215-6DA47EF883D8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface ISimpleAudioVolume {
  [PreserveSig] int SetMasterVolume(float level, IntPtr context);
  [PreserveSig] int GetMasterVolume(out float level);
}

public static class AppVolume {
  // Имя процесса обычно спрятано в id медиасессии. Firefox вместо имени отдаёт хеш из 16 знаков.
  static bool Matches(string id, string process) {
    if (process.Length < 3) return false;
    if (id.IndexOf(process, StringComparison.OrdinalIgnoreCase) >= 0) return true;
    return process.Equals("firefox", StringComparison.OrdinalIgnoreCase) && Regex.IsMatch(id, "^[0-9A-F]{16}$");
  }

  static List<ISimpleAudioVolume> Find(string id) {
    var found = new List<ISimpleAudioVolume>();
    IMMDevice device;
    if (((IMMDeviceEnumerator)new DeviceEnumerator()).GetDefaultAudioEndpoint(0, 1, out device) != 0) return found;
    var iid = typeof(IAudioSessionManager2).GUID;
    object manager;
    if (device.Activate(ref iid, 23, IntPtr.Zero, out manager) != 0) return found;
    IAudioSessionEnumerator sessions;
    if (((IAudioSessionManager2)manager).GetSessionEnumerator(out sessions) != 0) return found;
    int count;
    sessions.GetCount(out count);
    for (int i = 0; i < count; i++) {
      object session;
      if (sessions.GetSession(i, out session) != 0) continue;
      var control = (IAudioSessionControl2)session;
      int state;
      uint pid;
      control.GetState(out state);
      if (state == 2 || control.GetProcessId(out pid) != 0) continue; // 2 = сессия закрыта
      string name;
      try { using (var p = Process.GetProcessById((int)pid)) name = p.ProcessName; } catch { continue; }
      if (Matches(id, name)) found.Add((ISimpleAudioVolume)session);
    }
    return found;
  }

  // -1, если приложения нет в микшере
  public static double Get(string id) {
    double max = -1;
    foreach (var volume in Find(id)) {
      float level;
      if (volume.GetMasterVolume(out level) == 0) max = Math.Max(max, level);
    }
    return Math.Round(max, 2);
  }

  public static void Set(string id, float level) {
    foreach (var volume in Find(id)) volume.SetMasterVolume(Math.Min(1f, Math.Max(0f, level)), IntPtr.Zero);
  }
}
