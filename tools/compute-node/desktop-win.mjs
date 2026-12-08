/**
 * 研协本机助手的 Windows 原生部分（docs/desktop-client.md）：不另装任何东西，用系统自带的
 * Windows PowerShell 5.1 现场编译一段 C#（.NET Framework），起两个常驻辅助进程：
 *
 * - serve（MTA）：截图、窗口列表与切换、UI Automation 元素树、鼠标键盘（SendInput）。
 * - tray（STA，WinForms 消息循环）：托盘图标与菜单、本机确认对话框、「正在被控制」横幅、
 *   紧急停止热键 Ctrl+Alt+Shift+Q。
 *
 * 两个进程都只和本进程用 stdin / stdout 一行一个 JSON 通信，不开任何端口。
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const WIN_CS = String.raw`
using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Automation;
using System.Windows.Forms;
using W = System.Windows;
using WC = System.Windows.Controls;
using WM = System.Windows.Media;
using WA = System.Windows.Media.Animation;
using WT = System.Windows.Threading;
using WMk = System.Windows.Markup;
using WI = System.Windows.Interop;

public static class SrhDesk {
  // ------------------------------------------------------------ Win32
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint n, INPUT[] inputs, int size);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder sb, int max);
  [DllImport("user32.dll")] static extern int GetWindowTextLength(IntPtr h);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint cmd);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int attr, out int val, int size);
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] static extern bool RegisterHotKey(IntPtr h, int id, uint mods, uint vk);
  [DllImport("user32.dll")] static extern bool DestroyIcon(IntPtr h);

  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
  [StructLayout(LayoutKind.Sequential)] struct MOUSEINPUT { public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Sequential)] struct KEYBDINPUT { public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Explicit)] struct INPUTUNION { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
  [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint type; public INPUTUNION u; }

  static JavaScriptSerializer Js() { var j = new JavaScriptSerializer(); j.MaxJsonLength = int.MaxValue; return j; }
  static readonly object OutLock = new object();
  static void Emit(object o) {
    string s = Js().Serialize(o);
    lock (OutLock) { Console.Out.WriteLine(s); Console.Out.Flush(); }
  }
  static void SetupConsole() {
    Console.InputEncoding = new UTF8Encoding(false);
    Console.OutputEncoding = new UTF8Encoding(false);
  }

  static string S(Dictionary<string, object> d, string k, string def) {
    object v; return d != null && d.TryGetValue(k, out v) && v != null ? Convert.ToString(v) : def;
  }
  static long L(Dictionary<string, object> d, string k, long def) {
    object v; return d != null && d.TryGetValue(k, out v) && v != null ? Convert.ToInt64(v) : def;
  }
  static bool B(Dictionary<string, object> d, string k, bool def) {
    object v; return d != null && d.TryGetValue(k, out v) && v != null ? Convert.ToBoolean(v) : def;
  }

  // ------------------------------------------------------------ serve：动作
  public static void Serve() {
    SetProcessDPIAware();
    SetupConsole();
    var js = Js();
    string line;
    while ((line = Console.In.ReadLine()) != null) {
      if (line.Trim().Length == 0) continue;
      object id = null;
      var resp = new Dictionary<string, object>();
      try {
        var req = js.Deserialize<Dictionary<string, object>>(line);
        req.TryGetValue("id", out id);
        resp["id"] = id;
        resp["result"] = Handle(req);
        resp["ok"] = true;
      } catch (Exception e) {
        resp["id"] = id;
        resp["ok"] = false;
        resp["error"] = e.InnerException != null ? e.InnerException.Message : e.Message;
      }
      Emit(resp);
    }
  }

  static object Handle(Dictionary<string, object> r) {
    string op = S(r, "op", "");
    switch (op) {
      case "screen": return ScreenInfo();
      case "screenshot": return Screenshot((int)L(r, "maxWidth", 1280));
      case "windows": return Windows();
      case "focus": case "focus_window": return Focus(L(r, "hwnd", 0));
      case "uia": return Uia(L(r, "hwnd", 0), (int)L(r, "max", 150));
      case "click": return Click((int)L(r, "x", 0), (int)L(r, "y", 0), S(r, "button", "left"), (int)L(r, "count", 1));
      case "move": SetCursorPos((int)L(r, "x", 0), (int)L(r, "y", 0)); return true;
      case "drag": return Drag((int)L(r, "x", 0), (int)L(r, "y", 0), (int)L(r, "x2", 0), (int)L(r, "y2", 0));
      case "scroll": return Scroll((int)L(r, "x", 0), (int)L(r, "y", 0), (int)L(r, "dy", 0), (int)L(r, "dx", 0));
      case "type": return TypeText(S(r, "text", ""));
      case "key": return Keys(S(r, "keys", ""));
      case "open": return Open(S(r, "target", ""));
      case "ping": return "pong";
    }
    throw new Exception("unknown op " + op);
  }

  /** 用系统的「打开」：程序名（PATH / App Paths 里的）、文件、http(s) 网址；不经过命令行解释器 */
  static object Open(string target) {
    if (target.Length == 0 || target.Length > 1000) throw new Exception("要打开的目标为空或太长");
    var psi = new ProcessStartInfo(target);
    psi.UseShellExecute = true;
    Process.Start(psi);
    return true;
  }

  static object ScreenInfo() {
    var v = SystemInformation.VirtualScreen;
    var p = Screen.PrimaryScreen.Bounds;
    var d = new Dictionary<string, object>();
    d["left"] = v.Left; d["top"] = v.Top; d["width"] = v.Width; d["height"] = v.Height;
    d["primary"] = new int[] { p.Left, p.Top, p.Width, p.Height };
    return d;
  }

  static object Screenshot(int maxWidth) {
    var v = SystemInformation.VirtualScreen;
    using (var bmp = new Bitmap(v.Width, v.Height, PixelFormat.Format24bppRgb)) {
      using (var g = Graphics.FromImage(bmp)) g.CopyFromScreen(v.Left, v.Top, 0, 0, v.Size);
      double scale = maxWidth > 0 && v.Width > maxWidth ? (double)maxWidth / v.Width : 1.0;
      int w = (int)Math.Round(v.Width * scale), h = (int)Math.Round(v.Height * scale);
      using (var small = new Bitmap(w, h, PixelFormat.Format24bppRgb)) {
        using (var g2 = Graphics.FromImage(small)) {
          g2.InterpolationMode = InterpolationMode.HighQualityBicubic;
          g2.DrawImage(bmp, 0, 0, w, h);
        }
        var enc = Array.Find(ImageCodecInfo.GetImageEncoders(), e => e.MimeType == "image/jpeg");
        var ps = new EncoderParameters(1);
        ps.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, 72L);
        using (var ms = new MemoryStream()) {
          small.Save(ms, enc, ps);
          var d = new Dictionary<string, object>();
          d["mime"] = "image/jpeg";
          d["base64"] = Convert.ToBase64String(ms.ToArray());
          d["width"] = w; d["height"] = h; d["scale"] = scale;
          d["left"] = v.Left; d["top"] = v.Top;
          return d;
        }
      }
    }
  }

  static string Title(IntPtr h) {
    int n = GetWindowTextLength(h);
    if (n <= 0) return "";
    var sb = new StringBuilder(n + 1);
    GetWindowText(h, sb, sb.Capacity);
    return sb.ToString();
  }

  static object Windows() {
    var list = new List<object>();
    IntPtr fg = GetForegroundWindow();
    EnumWindows(delegate (IntPtr h, IntPtr l) {
      if (!IsWindowVisible(h) || GetWindow(h, 4) != IntPtr.Zero) return true;
      int cloaked = 0;
      DwmGetWindowAttribute(h, 14, out cloaked, 4);
      if (cloaked != 0) return true;
      string t = Title(h);
      if (t.Length == 0) return true;
      RECT rc; GetWindowRect(h, out rc);
      if (rc.Right - rc.Left <= 1 || rc.Bottom - rc.Top <= 1) return true;
      uint pid; GetWindowThreadProcessId(h, out pid);
      string proc = "";
      try { proc = Process.GetProcessById((int)pid).ProcessName; } catch { }
      var d = new Dictionary<string, object>();
      d["hwnd"] = h.ToInt64(); d["title"] = t; d["process"] = proc;
      d["rect"] = new int[] { rc.Left, rc.Top, rc.Right - rc.Left, rc.Bottom - rc.Top };
      d["minimized"] = IsIconic(h); d["foreground"] = h == fg;
      list.Add(d);
      return list.Count < 60;
    }, IntPtr.Zero);
    return list;
  }

  static object Focus(long hwnd) {
    var h = new IntPtr(hwnd);
    if (IsIconic(h)) ShowWindow(h, 9);
    // 系统的前台锁：先按一下 Alt 让本进程拿到设置前台的资格
    var alt = new INPUT[2];
    alt[0].type = 1; alt[0].u.ki.wVk = 0x12;
    alt[1].type = 1; alt[1].u.ki.wVk = 0x12; alt[1].u.ki.dwFlags = 2;
    SendInput(2, alt, Marshal.SizeOf(typeof(INPUT)));
    bool ok = SetForegroundWindow(h);
    Thread.Sleep(150);
    return ok && GetForegroundWindow() == h;
  }

  static readonly HashSet<string> Interactive = new HashSet<string>(new string[] {
    "Button", "Edit", "Hyperlink", "MenuItem", "ListItem", "TreeItem", "TabItem", "CheckBox",
    "RadioButton", "ComboBox", "SplitButton", "Slider", "Spinner", "DataItem", "Document"
  });

  static object Uia(long hwnd, int max) {
    IntPtr h = hwnd != 0 ? new IntPtr(hwnd) : GetForegroundWindow();
    if (h == IntPtr.Zero) throw new Exception("没有前台窗口");
    var root = AutomationElement.FromHandle(h);
    var cond = new AndCondition(
      new PropertyCondition(AutomationElement.IsOffscreenProperty, false),
      new PropertyCondition(AutomationElement.IsControlElementProperty, true));
    var all = root.FindAll(TreeScope.Descendants, cond);
    var act = new List<object>();
    var text = new List<object>();
    int seen = 0;
    foreach (AutomationElement e in all) {
      if (++seen > 4000 || act.Count + text.Count >= max * 2) break;
      try {
        var c = e.Current;
        var r = c.BoundingRectangle;
        if (r.IsEmpty || double.IsInfinity(r.Width) || r.Width < 2 || r.Height < 2) continue;
        string type = c.ControlType.ProgrammaticName.Replace("ControlType.", "");
        string name = (c.Name ?? "").Trim();
        if (name.Length > 80) name = name.Substring(0, 80) + "…";
        bool inter = Interactive.Contains(type);
        if (!inter && (type != "Text" || name.Length == 0)) continue;
        var d = new Dictionary<string, object>();
        d["type"] = type; d["name"] = name;
        d["x"] = (int)(r.Left + r.Width / 2); d["y"] = (int)(r.Top + r.Height / 2);
        d["w"] = (int)r.Width; d["h"] = (int)r.Height;
        if (!c.IsEnabled) d["disabled"] = true;
        if (type == "Edit" || type == "ComboBox") {
          object vp;
          if (e.TryGetCurrentPattern(ValuePattern.Pattern, out vp)) {
            string val = ((ValuePattern)vp).Current.Value ?? "";
            if (((ValuePattern)vp).Current.IsReadOnly == false && c.IsPassword) val = "（密码框）";
            if (val.Length > 80) val = val.Substring(0, 80) + "…";
            d["value"] = val;
          }
        }
        (inter ? act : text).Add(d);
      } catch { }
    }
    var outList = new List<object>();
    foreach (var a in act) { if (outList.Count >= max) break; outList.Add(a); }
    foreach (var t in text) { if (outList.Count >= max) break; outList.Add(t); }
    var res = new Dictionary<string, object>();
    res["window"] = Title(h);
    res["hwnd"] = h.ToInt64();
    res["elements"] = outList;
    res["truncated"] = act.Count + text.Count > outList.Count;
    return res;
  }

  static void Mouse(uint flags, uint data) {
    var inp = new INPUT[1];
    inp[0].type = 0; inp[0].u.mi.dwFlags = flags; inp[0].u.mi.mouseData = data;
    SendInput(1, inp, Marshal.SizeOf(typeof(INPUT)));
  }

  static object Click(int x, int y, string button, int count) {
    SetCursorPos(x, y);
    Thread.Sleep(30);
    uint down = 0x2, up = 0x4;
    if (button == "right") { down = 0x8; up = 0x10; }
    else if (button == "middle") { down = 0x20; up = 0x40; }
    for (int i = 0; i < Math.Max(1, Math.Min(count, 3)); i++) {
      Mouse(down, 0); Thread.Sleep(20); Mouse(up, 0); Thread.Sleep(60);
    }
    return true;
  }

  static object Drag(int x, int y, int x2, int y2) {
    SetCursorPos(x, y); Thread.Sleep(40);
    Mouse(0x2, 0);
    for (int i = 1; i <= 12; i++) {
      SetCursorPos(x + (x2 - x) * i / 12, y + (y2 - y) * i / 12);
      Thread.Sleep(15);
    }
    Mouse(0x4, 0);
    return true;
  }

  static object Scroll(int x, int y, int dy, int dx) {
    SetCursorPos(x, y); Thread.Sleep(30);
    if (dy != 0) Mouse(0x800, unchecked((uint)(-dy * 120)));
    if (dx != 0) Mouse(0x1000, unchecked((uint)(dx * 120)));
    return true;
  }

  static void Key(ushort vk, bool up) {
    var inp = new INPUT[1];
    inp[0].type = 1; inp[0].u.ki.wVk = vk;
    uint f = up ? 2u : 0u;
    if ((vk >= 0x21 && vk <= 0x28) || vk == 0x2D || vk == 0x2E || vk == 0x5B) f |= 1;
    inp[0].u.ki.dwFlags = f;
    SendInput(1, inp, Marshal.SizeOf(typeof(INPUT)));
  }

  static object TypeText(string text) {
    foreach (char ch in text) {
      if (ch == '\r') continue;
      if (ch == '\n') { Key(0x0D, false); Key(0x0D, true); continue; }
      if (ch == '\t') { Key(0x09, false); Key(0x09, true); continue; }
      var inp = new INPUT[2];
      inp[0].type = 1; inp[0].u.ki.wScan = ch; inp[0].u.ki.dwFlags = 4;
      inp[1].type = 1; inp[1].u.ki.wScan = ch; inp[1].u.ki.dwFlags = 4 | 2;
      SendInput(2, inp, Marshal.SizeOf(typeof(INPUT)));
      Thread.Sleep(4);
    }
    return true;
  }

  static ushort Vk(string k) {
    switch (k) {
      case "ctrl": case "control": return 0x11;
      case "shift": return 0x10;
      case "alt": return 0x12;
      case "win": case "meta": case "cmd": case "super": return 0x5B;
      case "enter": case "return": return 0x0D;
      case "esc": case "escape": return 0x1B;
      case "tab": return 0x09;
      case "backspace": return 0x08;
      case "delete": case "del": return 0x2E;
      case "insert": return 0x2D;
      case "space": return 0x20;
      case "up": return 0x26;
      case "down": return 0x28;
      case "left": return 0x25;
      case "right": return 0x27;
      case "home": return 0x24;
      case "end": return 0x23;
      case "pageup": return 0x21;
      case "pagedown": return 0x22;
    }
    if (k.Length >= 2 && k[0] == 'f') { int n; if (int.TryParse(k.Substring(1), out n) && n >= 1 && n <= 12) return (ushort)(0x6F + n); }
    if (k.Length == 1) {
      char c = char.ToUpperInvariant(k[0]);
      if ((c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9')) return (ushort)c;
      switch (c) { case ',': return 0xBC; case '.': return 0xBE; case '/': return 0xBF; case ';': return 0xBA; case '-': return 0xBD; case '=': return 0xBB; }
    }
    throw new Exception("不认识的按键：" + k);
  }

  static object Keys(string chord) {
    var parts = chord.ToLowerInvariant().Split(new char[] { '+' }, StringSplitOptions.RemoveEmptyEntries);
    var vks = new List<ushort>();
    foreach (var p in parts) vks.Add(Vk(p.Trim()));
    foreach (var v in vks) { Key(v, false); Thread.Sleep(15); }
    for (int i = vks.Count - 1; i >= 0; i--) { Key(vks[i], true); Thread.Sleep(15); }
    return true;
  }

  // ------------------------------------------------------------ tray：托盘、确认、横幅、红框、热键
  // 界面用 WPF（圆角、阴影、动画），托盘图标与菜单用 WinForms；同一个 STA 线程跑 WPF 的 Dispatcher 消息循环。
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int idx);
  [DllImport("user32.dll")] static extern int SetWindowLong(IntPtr h, int idx, int val);

  class HotkeyWindow : NativeWindow {
    public Action OnHotkey;
    public HotkeyWindow() { CreateHandle(new CreateParams()); }
    protected override void WndProc(ref Message m) {
      if (m.Msg == 0x0312 && OnHotkey != null) OnHotkey();
      base.WndProc(ref m);
    }
  }

  static bool DarkTheme() {
    try {
      using (var k = Microsoft.Win32.Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize")) {
        object v = k == null ? null : k.GetValue("AppsUseLightTheme");
        return v is int && (int)v == 0;
      }
    } catch { return false; }
  }

  static string Pal(string xaml) {
    bool d = DarkTheme();
    return xaml
      .Replace("#BG#", d ? "#FF1F1F1D" : "#FFFFFFFF")
      .Replace("#FG#", d ? "#FFEDECE7" : "#FF1C1C1A")
      .Replace("#MUT#", d ? "#FF9B9A94" : "#FF6B6A65")
      .Replace("#LINE#", d ? "#FF34332F" : "#FFE8E7E2")
      .Replace("#SUB#", d ? "#FF292927" : "#FFF4F4F1")
      .Replace("#SUBH#", d ? "#FF31312E" : "#FFECECE8")
      .Replace("#ACC#", d ? "#FF5B93F8" : "#FF2563EB")
      .Replace("#ACCSOFT#", d ? "#335B93F8" : "#1F2563EB");
  }

  const string NS = "xmlns='http://schemas.microsoft.com/winfx/2006/xaml/presentation' xmlns:x='http://schemas.microsoft.com/winfx/2006/xaml'";

  const string BTN = @"
<Style x:Key='Btn' TargetType='Button'>
  <Setter Property='Height' Value='40'/>
  <Setter Property='FontSize' Value='13'/>
  <Setter Property='Cursor' Value='Hand'/>
  <Setter Property='BorderThickness' Value='0'/>
  <Setter Property='FocusVisualStyle' Value='{x:Null}'/>
  <Setter Property='Template'><Setter.Value>
    <ControlTemplate TargetType='Button'>
      <Border x:Name='b' CornerRadius='11' Background='{TemplateBinding Background}' BorderBrush='{TemplateBinding BorderBrush}'
              BorderThickness='{TemplateBinding BorderThickness}' SnapsToDevicePixels='True'>
        <ContentPresenter Margin='{TemplateBinding Padding}' HorizontalAlignment='Center' VerticalAlignment='Center'
                          TextElement.Foreground='{TemplateBinding Foreground}' TextElement.FontWeight='{TemplateBinding FontWeight}'/>
      </Border>
      <ControlTemplate.Triggers>
        <Trigger Property='IsMouseOver' Value='True'><Setter TargetName='b' Property='Opacity' Value='0.86'/></Trigger>
        <Trigger Property='IsPressed' Value='True'><Setter TargetName='b' Property='Opacity' Value='0.72'/></Trigger>
        <Trigger Property='IsKeyboardFocused' Value='True'>
          <Setter TargetName='b' Property='BorderBrush' Value='#ACC#'/><Setter TargetName='b' Property='BorderThickness' Value='2'/>
        </Trigger>
      </ControlTemplate.Triggers>
    </ControlTemplate>
  </Setter.Value></Setter>
</Style>
<Style x:Key='Chip' TargetType='Border'>
  <Setter Property='CornerRadius' Value='13'/>
  <Setter Property='Background' Value='#SUB#'/>
  <Setter Property='Padding' Value='11,5'/>
  <Setter Property='Margin' Value='0,0,6,6'/>
</Style>";

  public const string CONFIRM = @"
<Window NS WindowStyle='None' AllowsTransparency='True' Background='Transparent' Topmost='True' ShowInTaskbar='False'
        SizeToContent='WidthAndHeight' WindowStartupLocation='CenterScreen' ResizeMode='NoResize'
        FontFamily='Microsoft YaHei UI, Segoe UI' UseLayoutRounding='True' TextOptions.TextFormattingMode='Display'>
  <Window.Resources>BTN</Window.Resources>
  <Grid Margin='36'>
    <Border x:Name='Card' Width='428' CornerRadius='18' Background='#BG#' BorderBrush='#LINE#' BorderThickness='1'
            Opacity='0' RenderTransformOrigin='0.5,0.5'>
      <Border.RenderTransform>
        <TransformGroup><ScaleTransform x:Name='Sc' ScaleX='0.96' ScaleY='0.96'/><TranslateTransform x:Name='Tr' Y='12'/></TransformGroup>
      </Border.RenderTransform>
      <Border.Effect><DropShadowEffect BlurRadius='44' ShadowDepth='14' Direction='270' Opacity='0.22' Color='#000000'/></Border.Effect>
      <StackPanel Margin='26,22,26,24'>
        <DockPanel LastChildFill='True'>
          <TextBlock x:Name='Count' DockPanel.Dock='Right' Foreground='#MUT#' FontSize='12' VerticalAlignment='Center'/>
          <Border Width='22' Height='22' CornerRadius='7' Background='#ACC#'>
            <TextBlock Text='研' Foreground='White' FontSize='12' FontWeight='Bold' HorizontalAlignment='Center' VerticalAlignment='Center'/>
          </Border>
          <TextBlock Text='研协本机助手' Margin='9,0,0,0' Foreground='#MUT#' FontSize='12' VerticalAlignment='Center'/>
        </DockPanel>
        <Border Margin='0,12,0,0' Height='3' CornerRadius='1.5' Background='#SUB#' ClipToBounds='True'>
          <Border x:Name='Bar' CornerRadius='1.5' Background='#ACC#' RenderTransformOrigin='0,0.5'>
            <Border.RenderTransform><ScaleTransform x:Name='BarS'/></Border.RenderTransform>
          </Border>
        </Border>
        <TextBlock Text='允许研协控制这台电脑？' Margin='0,18,0,0' FontSize='20' FontWeight='SemiBold' Foreground='#FG#'/>
        <TextBlock Text='只在你允许的时间内有效，到期自动收回。' Margin='0,6,0,0' FontSize='12.5' Foreground='#MUT#' TextWrapping='Wrap'/>
        <Border Margin='0,16,0,0' CornerRadius='13' Background='#SUB#' Padding='14,12'>
          <DockPanel>
            <Grid Width='36' Height='36'>
              <Ellipse Fill='#ACCSOFT#'/>
              <TextBlock x:Name='Initial' Foreground='#ACC#' FontSize='15' FontWeight='SemiBold' HorizontalAlignment='Center' VerticalAlignment='Center'/>
            </Grid>
            <StackPanel Margin='12,0,0,0' VerticalAlignment='Center'>
              <TextBlock x:Name='Who' FontSize='14' FontWeight='SemiBold' Foreground='#FG#' TextTrimming='CharacterEllipsis'/>
              <TextBlock x:Name='Session' FontSize='12' Foreground='#MUT#' TextTrimming='CharacterEllipsis' Margin='0,3,0,0'/>
            </StackPanel>
          </DockPanel>
        </Border>
        <TextBlock Text='允许后它可以' Margin='0,16,0,8' FontSize='12' Foreground='#MUT#'/>
        <WrapPanel>
          <Border Style='{StaticResource Chip}'><TextBlock Text='查看屏幕与窗口' FontSize='12' Foreground='#FG#'/></Border>
          <Border Style='{StaticResource Chip}'><TextBlock Text='移动鼠标、点击' FontSize='12' Foreground='#FG#'/></Border>
          <Border Style='{StaticResource Chip}'><TextBlock Text='输入文字与快捷键' FontSize='12' Foreground='#FG#'/></Border>
          <Border Style='{StaticResource Chip}'><TextBlock Text='打开程序和网址' FontSize='12' Foreground='#FG#'/></Border>
        </WrapPanel>
        <Border Margin='0,10,0,0' CornerRadius='11' BorderBrush='#LINE#' BorderThickness='1' Padding='12,10'>
          <TextBlock TextWrapping='Wrap' FontSize='12' LineHeight='20' Foreground='#MUT#'>控制期间屏幕四周会亮起红框，顶部有提示条。<LineBreak/>随时按 <Run Foreground='#FG#' FontWeight='SemiBold'>Ctrl+Alt+Shift+Q</Run> 或点提示条上的「停止」立即收回。</TextBlock>
        </Border>
        <Grid Margin='0,20,0,0'>
          <Grid.ColumnDefinitions>
            <ColumnDefinition Width='*'/><ColumnDefinition Width='8'/><ColumnDefinition Width='*'/><ColumnDefinition Width='8'/><ColumnDefinition Width='1.25*'/>
          </Grid.ColumnDefinitions>
          <Button x:Name='Deny' Grid.Column='0' Style='{StaticResource Btn}' Background='#SUB#' Foreground='#FG#' Content='拒绝' IsCancel='True' IsDefault='True'/>
          <Button x:Name='Allow60' Grid.Column='2' Style='{StaticResource Btn}' Background='#SUB#' Foreground='#FG#' Content='允许 1 小时'/>
          <Button x:Name='Allow15' Grid.Column='4' Style='{StaticResource Btn}' Background='#ACC#' Foreground='White' FontWeight='SemiBold' Content='允许 15 分钟'/>
        </Grid>
      </StackPanel>
    </Border>
  </Grid>
</Window>";

  public const string BANNER = @"
<Window NS WindowStyle='None' AllowsTransparency='True' Background='Transparent' Topmost='True' ShowInTaskbar='False'
        SizeToContent='WidthAndHeight' ShowActivated='False' ResizeMode='NoResize'
        FontFamily='Microsoft YaHei UI, Segoe UI' UseLayoutRounding='True' TextOptions.TextFormattingMode='Display'>
  <Window.Resources>BTN</Window.Resources>
  <Grid Margin='18,10,18,22'>
    <Border x:Name='Pill' CornerRadius='22' Background='#F21B1B1D' BorderBrush='#33FFFFFF' BorderThickness='1' Padding='16,6,6,6' Opacity='0'>
      <Border.RenderTransform><TranslateTransform x:Name='Tr' Y='-16'/></Border.RenderTransform>
      <Border.Effect><DropShadowEffect BlurRadius='26' ShadowDepth='6' Direction='270' Opacity='0.32' Color='#000000'/></Border.Effect>
      <StackPanel Orientation='Horizontal'>
        <Grid Width='14' Height='14' VerticalAlignment='Center'>
          <Ellipse x:Name='Pulse' Width='8' Height='8' Fill='#FFEF4444' RenderTransformOrigin='0.5,0.5'>
            <Ellipse.RenderTransform><ScaleTransform x:Name='PulseS'/></Ellipse.RenderTransform>
          </Ellipse>
          <Ellipse Width='8' Height='8' Fill='#FFEF4444'/>
        </Grid>
        <TextBlock Text='研协正在控制这台电脑' Margin='9,0,0,0' Foreground='White' FontSize='13' FontWeight='SemiBold' VerticalAlignment='Center'/>
        <TextBlock x:Name='Detail' Margin='10,0,14,0' Foreground='#A6FFFFFF' FontSize='12.5' VerticalAlignment='Center' MaxWidth='380' TextTrimming='CharacterEllipsis'/>
        <Button x:Name='Stop' Style='{StaticResource Btn}' Height='32' Padding='14,0' Background='#FFEF4444' Foreground='White' FontWeight='SemiBold'>
          <StackPanel Orientation='Horizontal'>
            <TextBlock Text='停止' VerticalAlignment='Center'/>
            <Border Margin='8,0,0,0' CornerRadius='5' Background='#33FFFFFF' Padding='6,1'>
              <TextBlock Text='Ctrl Alt Shift Q' FontSize='11' FontWeight='Normal' VerticalAlignment='Center'/>
            </Border>
          </StackPanel>
        </Button>
      </StackPanel>
    </Border>
  </Grid>
</Window>";

  const string FRAME = @"
<Window NS WindowStyle='None' AllowsTransparency='True' Background='Transparent' Topmost='True' ShowInTaskbar='False'
        ShowActivated='False' ResizeMode='NoResize' IsHitTestVisible='False' Focusable='False'>
  <Grid x:Name='F' Opacity='0'>
    <Border BorderThickness='12' Opacity='0.16'>
      <Border.BorderBrush>
        <LinearGradientBrush StartPoint='0,0' EndPoint='1,1'>
          <GradientStop Color='#FFEF4444' Offset='0'/><GradientStop Color='#FFF97316' Offset='0.5'/><GradientStop Color='#FFEF4444' Offset='1'/>
        </LinearGradientBrush>
      </Border.BorderBrush>
    </Border>
    <Border BorderThickness='3'>
      <Border.BorderBrush>
        <LinearGradientBrush StartPoint='0,0' EndPoint='1,1'>
          <GradientStop Color='#FFEF4444' Offset='0'/><GradientStop Color='#FFF97316' Offset='0.5'/><GradientStop Color='#FFEF4444' Offset='1'/>
        </LinearGradientBrush>
      </Border.BorderBrush>
    </Border>
  </Grid>
</Window>";

  public static W.Window LoadWindow(string xaml) {
    string s = xaml.Replace("BTN", BTN).Replace("Window NS ", "Window " + NS + " ");
    return (W.Window)WMk.XamlReader.Parse(Pal(s));
  }

  static void Anim(WA.IAnimatable target, W.DependencyProperty p, double from, double to, int ms, bool ease) {
    var a = new WA.DoubleAnimation(from, to, TimeSpan.FromMilliseconds(ms));
    if (ease) { var e = new WA.CubicEase(); e.EasingMode = WA.EasingMode.EaseOut; a.EasingFunction = e; }
    target.BeginAnimation(p, a);
  }

  /** 不抢焦点；clickThrough = 鼠标穿透（红框） */
  static void NoActivate(W.Window w, bool clickThrough) {
    var h = new WI.WindowInteropHelper(w).Handle;
    int ex = GetWindowLong(h, -20) | 0x08000000 | 0x80;
    if (clickThrough) ex |= 0x20 | 0x80000;
    SetWindowLong(h, -20, ex);
  }

  static W.Window bannerWin;
  static WC.TextBlock bannerDetail;
  static readonly List<W.Window> frameWins = new List<W.Window>();

  static void PlaceBanner() {
    if (bannerWin == null) return;
    var wa = W.SystemParameters.WorkArea;
    bannerWin.Left = wa.Left + (wa.Width - bannerWin.ActualWidth) / 2;
    bannerWin.Top = wa.Top;
  }

  static void ShowControl(bool on, string detail, Action onStop) {
    if (on) {
      if (bannerWin == null) {
        var w = LoadWindow(BANNER);
        bannerWin = w;
        bannerDetail = (WC.TextBlock)w.FindName("Detail");
        ((WC.Button)w.FindName("Stop")).Click += delegate { onStop(); };
        w.SourceInitialized += delegate { NoActivate(w, false); };
        w.SizeChanged += delegate { PlaceBanner(); };
        w.Loaded += delegate {
          PlaceBanner();
          var pill = (W.UIElement)w.FindName("Pill");
          Anim(pill, W.UIElement.OpacityProperty, 0, 1, 200, false);
          Anim((WM.TranslateTransform)w.FindName("Tr"), WM.TranslateTransform.YProperty, -16, 0, 320, true);
          var pulse = (W.UIElement)w.FindName("Pulse");
          var ps = (WM.ScaleTransform)w.FindName("PulseS");
          var grow = new WA.DoubleAnimation(1, 2.4, TimeSpan.FromMilliseconds(1400)); grow.RepeatBehavior = WA.RepeatBehavior.Forever;
          var fade = new WA.DoubleAnimation(0.7, 0, TimeSpan.FromMilliseconds(1400)); fade.RepeatBehavior = WA.RepeatBehavior.Forever;
          ps.BeginAnimation(WM.ScaleTransform.ScaleXProperty, grow);
          ps.BeginAnimation(WM.ScaleTransform.ScaleYProperty, grow);
          pulse.BeginAnimation(W.UIElement.OpacityProperty, fade);
        };
        // 红框：每块屏幕一个，鼠标穿透，不抢焦点；静止不动画（不费显卡）
        double scale = 1.0;
        using (var g = Graphics.FromHwnd(IntPtr.Zero)) scale = g.DpiX / 96.0;
        foreach (Screen sc in Screen.AllScreens) {
          var f = LoadWindow(FRAME);
          f.Left = sc.Bounds.Left / scale; f.Top = sc.Bounds.Top / scale;
          f.Width = sc.Bounds.Width / scale; f.Height = sc.Bounds.Height / scale;
          var ff = f;
          f.SourceInitialized += delegate { NoActivate(ff, true); };
          f.Loaded += delegate { Anim((W.UIElement)ff.FindName("F"), W.UIElement.OpacityProperty, 0, 0.9, 260, false); };
          f.Show();
          frameWins.Add(f);
        }
        w.Show();
      }
      bannerDetail.Text = detail;
    } else {
      if (bannerWin != null) {
        var w = bannerWin;
        bannerWin = null;
        var a = new WA.DoubleAnimation(0, TimeSpan.FromMilliseconds(160));
        a.Completed += delegate { w.Close(); };
        ((W.UIElement)w.FindName("Pill")).BeginAnimation(W.UIElement.OpacityProperty, a);
      }
      foreach (var f in frameWins) {
        var ff = f;
        var a = new WA.DoubleAnimation(0, TimeSpan.FromMilliseconds(200));
        a.Completed += delegate { ff.Close(); };
        ((W.UIElement)ff.FindName("F")).BeginAnimation(W.UIElement.OpacityProperty, a);
      }
      frameWins.Clear();
    }
  }

  static Icon MakeIcon(Color c, bool dot) {
    using (var bmp = new Bitmap(32, 32)) {
      using (var g = Graphics.FromImage(bmp)) {
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.AntiAliasGridFit;
        g.Clear(Color.Transparent);
        using (var path = new GraphicsPath()) {
          int r = 9; var rc = new Rectangle(1, 1, 30, 30);
          path.AddArc(rc.X, rc.Y, r * 2, r * 2, 180, 90);
          path.AddArc(rc.Right - r * 2, rc.Y, r * 2, r * 2, 270, 90);
          path.AddArc(rc.Right - r * 2, rc.Bottom - r * 2, r * 2, r * 2, 0, 90);
          path.AddArc(rc.X, rc.Bottom - r * 2, r * 2, r * 2, 90, 90);
          path.CloseFigure();
          using (var br = new SolidBrush(c)) g.FillPath(br, path);
        }
        using (var f = new Font("Microsoft YaHei UI", 15f, FontStyle.Bold, GraphicsUnit.Pixel))
        using (var w = new SolidBrush(Color.White)) {
          var sf = new StringFormat(); sf.Alignment = StringAlignment.Center; sf.LineAlignment = StringAlignment.Center;
          g.DrawString("研", f, w, new RectangleF(0, 1, 32, 32), sf);
        }
        if (dot) {
          using (var o = new SolidBrush(Color.White)) g.FillEllipse(o, 21, 1, 10, 10);
          using (var rd = new SolidBrush(Color.FromArgb(239, 68, 68))) g.FillEllipse(rd, 23, 3, 6, 6);
        }
      }
      IntPtr hi = bmp.GetHicon();
      var ico = (Icon)Icon.FromHandle(hi).Clone();
      DestroyIcon(hi);
      return ico;
    }
  }

  class MenuColors : ProfessionalColorTable {
    readonly bool d;
    public MenuColors(bool dark) { d = dark; }
    public override Color ToolStripDropDownBackground { get { return d ? Color.FromArgb(31, 31, 29) : Color.White; } }
    public override Color ImageMarginGradientBegin { get { return ToolStripDropDownBackground; } }
    public override Color ImageMarginGradientMiddle { get { return ToolStripDropDownBackground; } }
    public override Color ImageMarginGradientEnd { get { return ToolStripDropDownBackground; } }
    public override Color MenuBorder { get { return d ? Color.FromArgb(52, 51, 47) : Color.FromArgb(232, 231, 226); } }
    public override Color MenuItemBorder { get { return Color.Transparent; } }
    public override Color MenuItemSelected { get { return d ? Color.FromArgb(41, 41, 39) : Color.FromArgb(244, 244, 241); } }
    public override Color SeparatorDark { get { return MenuBorder; } }
    public override Color SeparatorLight { get { return MenuBorder; } }
  }

  public static void Tray() {
    SetProcessDPIAware();
    SetupConsole();
    System.Windows.Forms.Application.EnableVisualStyles();
    var disp = WT.Dispatcher.CurrentDispatcher;
    bool dark = DarkTheme();
    var icons = new Dictionary<string, Icon>();
    icons["idle"] = MakeIcon(Color.FromArgb(37, 99, 235), false);
    icons["offline"] = MakeIcon(Color.FromArgb(140, 140, 136), false);
    icons["control"] = MakeIcon(Color.FromArgb(37, 99, 235), true);
    var tray = new NotifyIcon();
    tray.Icon = icons["offline"]; tray.Text = "研协本机助手"; tray.Visible = true;
    var menu = new ContextMenuStrip();
    menu.Renderer = new ToolStripProfessionalRenderer(new MenuColors(dark));
    menu.Font = new Font("Microsoft YaHei UI", 9.5f);
    menu.ForeColor = dark ? Color.FromArgb(237, 236, 231) : Color.FromArgb(28, 28, 26);
    menu.ShowImageMargin = false;
    menu.Padding = new Padding(4, 6, 4, 6);
    var status = new ToolStripMenuItem("正在连接…"); status.Enabled = false;
    menu.Items.Add(status);
    menu.Items.Add(new ToolStripSeparator());
    Action<string, string> item = delegate (string label, string key) {
      var it = new ToolStripMenuItem(label);
      it.Padding = new Padding(6, 5, 6, 5);
      it.Click += delegate { var d = new Dictionary<string, object>(); d["type"] = "menu"; d["item"] = key; Emit(d); };
      menu.Items.Add(it);
    };
    item("打开本机控制台", "console");
    item("立即停止电脑控制    Ctrl+Alt+Shift+Q", "stop");
    menu.Items.Add(new ToolStripSeparator());
    item("退出研协本机助手", "quit");
    tray.ContextMenuStrip = menu;
    tray.DoubleClick += delegate { var d = new Dictionary<string, object>(); d["type"] = "menu"; d["item"] = "console"; Emit(d); };

    Action stopNow = delegate { var d = new Dictionary<string, object>(); d["type"] = "hotkey"; Emit(d); };
    var hk = new HotkeyWindow();
    hk.OnHotkey = stopNow;
    RegisterHotKey(hk.Handle, 1, 0x2 | 0x1 | 0x4 | 0x4000, (uint)'Q');

    Action<Dictionary<string, object>> handle = delegate (Dictionary<string, object> c) {
      try {
        string cmd = S(c, "cmd", "");
        if (cmd == "status") {
          string text = S(c, "text", "");
          status.Text = text;
          Icon ic; if (icons.TryGetValue(S(c, "state", "idle"), out ic)) tray.Icon = ic;
          string tip = "研协本机助手 · " + text;
          tray.Text = tip.Length > 63 ? tip.Substring(0, 63) : tip;
        } else if (cmd == "notify") {
          tray.ShowBalloonTip(5000, "研协本机助手", S(c, "text", ""), ToolTipIcon.Info);
        } else if (cmd == "banner") {
          ShowControl(B(c, "on", false), S(c, "text", ""), stopNow);
        } else if (cmd == "ask") {
          Ask(S(c, "id", ""), S(c, "who", "成员"), S(c, "session", ""), (int)L(c, "timeoutSec", 60));
        } else if (cmd == "exit") {
          tray.Visible = false; disp.InvokeShutdown();
        }
      } catch (Exception e) {
        Console.Error.WriteLine("tray: " + e.Message);
      }
    };

    var reader = new Thread(delegate () {
      var js = Js();
      string line;
      try {
        while ((line = Console.In.ReadLine()) != null) {
          Dictionary<string, object> c;
          try { c = js.Deserialize<Dictionary<string, object>>(line); } catch { continue; }
          disp.BeginInvoke(handle, c);
        }
      } catch { }
      disp.BeginInvoke(new Action(delegate { tray.Visible = false; disp.InvokeShutdown(); }));
    });
    reader.IsBackground = true;
    reader.Start();
    var ready = new Dictionary<string, object>(); ready["type"] = "ready"; Emit(ready);
    WT.Dispatcher.Run();
    tray.Visible = false;
  }

  /** 本机确认：允许 15 分钟 / 1 小时或拒绝；Enter、Esc、关窗、超时都算拒绝 */
  static void Ask(string id, string who, string session, int timeoutSec) {
    var w = LoadWindow(CONFIRM);
    var card = (W.UIElement)w.FindName("Card");
    ((WC.TextBlock)w.FindName("Who")).Text = who + " 的研协会话";
    ((WC.TextBlock)w.FindName("Initial")).Text = who.Length > 0 ? who.Substring(0, 1).ToUpperInvariant() : "研";
    ((WC.TextBlock)w.FindName("Session")).Text = session;
    var count = (WC.TextBlock)w.FindName("Count");
    var timer = new WT.DispatcherTimer(); timer.Interval = TimeSpan.FromSeconds(1);
    int left = timeoutSec; bool done = false;
    Action<bool, int> answer = delegate (bool allow, int minutes) {
      if (done) return; done = true; timer.Stop();
      var d = new Dictionary<string, object>();
      d["type"] = "answer"; d["id"] = id; d["allow"] = allow; d["minutes"] = minutes;
      Emit(d);
      var a = new WA.DoubleAnimation(0, TimeSpan.FromMilliseconds(140));
      a.Completed += delegate { w.Close(); };
      card.BeginAnimation(W.UIElement.OpacityProperty, a);
    };
    count.Text = left + " 秒后自动拒绝";
    timer.Tick += delegate { left--; count.Text = Math.Max(left, 0) + " 秒后自动拒绝"; if (left <= 0) answer(false, 0); };
    ((WC.Button)w.FindName("Deny")).Click += delegate { answer(false, 0); };
    ((WC.Button)w.FindName("Allow15")).Click += delegate { answer(true, 15); };
    ((WC.Button)w.FindName("Allow60")).Click += delegate { answer(true, 60); };
    w.Closed += delegate { answer(false, 0); };
    w.Loaded += delegate {
      Anim(card, W.UIElement.OpacityProperty, 0, 1, 180, false);
      Anim((WM.TranslateTransform)w.FindName("Tr"), WM.TranslateTransform.YProperty, 12, 0, 300, true);
      var sc = (WM.ScaleTransform)w.FindName("Sc");
      Anim(sc, WM.ScaleTransform.ScaleXProperty, 0.96, 1, 300, true);
      Anim(sc, WM.ScaleTransform.ScaleYProperty, 0.96, 1, 300, true);
      Anim((WM.ScaleTransform)w.FindName("BarS"), WM.ScaleTransform.ScaleXProperty, 1, 0, timeoutSec * 1000, false);
      timer.Start();
      w.Activate();
    };
    w.Show();
    System.Media.SystemSounds.Asterisk.Play();
  }
}
`;

const PS_PRELUDE = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing, PresentationFramework, PresentationCore, WindowsBase, System.Xaml
$refs = @('System.Windows.Forms', 'System.Drawing', 'System.Web.Extensions', 'UIAutomationClient', 'UIAutomationTypes', 'WindowsBase', 'PresentationFramework', 'PresentationCore', 'System.Xaml')
Add-Type -TypeDefinition ([IO.File]::ReadAllText((Join-Path $PSScriptRoot 'srh-desk.cs'))) -ReferencedAssemblies $refs
`;

/** 把 C# 与启动脚本写到状态目录（每次启动覆盖，保证与程序版本一致） */
export function writeHelperFiles(dir) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'srh-desk.cs'), WIN_CS, 'utf8');
  writeFileSync(join(dir, 'serve.ps1'), `${PS_PRELUDE}\n[SrhDesk]::Serve()\n`, 'utf8');
  writeFileSync(join(dir, 'tray.ps1'), `${PS_PRELUDE}\n[SrhDesk]::Tray()\n`, 'utf8');
}

/** 起一个辅助进程，按行收发 JSON */
function spawnHelper(dir, script, sta, onLine, onExit) {
  const child = spawn(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy',
      'Bypass',
      ...(sta ? ['-STA'] : ['-MTA']),
      '-File',
      join(dir, script),
    ],
    { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] },
  );
  let buf = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line) continue;
      try {
        onLine(JSON.parse(line));
      } catch {
        /* 不是 JSON（PowerShell 自己的输出）：忽略 */
      }
    }
  });
  let err = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (d) => (err = (err + d).slice(-4000)));
  child.on('exit', (code) => onExit(code, err));
  child.on('error', (e) => onExit(-1, e.message));
  child.stdin.setDefaultEncoding('utf8');
  return {
    child,
    send(obj) {
      if (child.stdin.writable) child.stdin.write(`${JSON.stringify(obj)}\n`);
    },
    kill() {
      try {
        child.stdin.end();
        child.kill();
      } catch {
        /* 已退出 */
      }
    },
  };
}

/** 动作辅助进程：请求 → Promise（一个一个排队执行，鼠标键盘不能并发） */
export class WinActions {
  constructor(dir, log = () => undefined) {
    this.dir = dir;
    this.log = log;
    this.seq = 0;
    this.pending = new Map();
    this.helper = null;
    this.chain = Promise.resolve();
  }

  ensure() {
    if (this.helper) return;
    this.helper = spawnHelper(
      this.dir,
      'serve.ps1',
      false,
      (msg) => {
        const p = this.pending.get(msg.id);
        if (!p) return;
        this.pending.delete(msg.id);
        clearTimeout(p.timer);
        if (msg.ok) p.resolve(msg.result);
        else p.reject(new Error(msg.error || '本机操作失败'));
      },
      (code, err) => {
        this.helper = null;
        for (const p of this.pending.values()) {
          clearTimeout(p.timer);
          p.reject(new Error(`本机操作进程退出（${code}）${err ? `：${err.slice(-300)}` : ''}`));
        }
        this.pending.clear();
        if (code) this.log(`电脑控制辅助进程退出（${code}）${err ? `：${err.slice(-500)}` : ''}`);
      },
    );
  }

  /** 首次调用要现场编译 C#（几秒），超时放宽 */
  call(op, args = {}, timeoutMs = 30_000) {
    const run = () =>
      new Promise((resolve, reject) => {
        this.ensure();
        const id = ++this.seq;
        const timer = setTimeout(() => {
          this.pending.delete(id);
          reject(new Error(`本机操作超时（${op}）`));
        }, timeoutMs);
        this.pending.set(id, { resolve, reject, timer });
        this.helper.send({ id, op, ...args });
      });
    const p = this.chain.then(run, run);
    this.chain = p.catch(() => undefined);
    return p;
  }

  close() {
    this.helper?.kill();
    this.helper = null;
  }
}

/** 托盘辅助进程：状态、通知、横幅、确认对话框；菜单与热键事件回调 onEvent */
export class WinTray {
  constructor(dir, onEvent, log = () => undefined) {
    this.dir = dir;
    this.onEvent = onEvent;
    this.log = log;
    this.asks = new Map();
    this.closed = false;
    this.start();
  }

  start() {
    this.helper = spawnHelper(
      this.dir,
      'tray.ps1',
      true,
      (msg) => {
        if (msg.type === 'answer') {
          const a = this.asks.get(msg.id);
          if (a) {
            this.asks.delete(msg.id);
            a({ allow: Boolean(msg.allow), minutes: Number(msg.minutes) || 0 });
          }
        } else this.onEvent(msg);
      },
      (code, err) => {
        for (const a of this.asks.values()) a({ allow: false, minutes: 0 });
        this.asks.clear();
        if (this.closed) return;
        this.log(`托盘进程退出（${code}）${err ? `：${err.slice(-500)}` : ''}，5 秒后重启`);
        setTimeout(() => !this.closed && this.start(), 5_000);
      },
    );
  }

  status(state, text) {
    this.helper.send({ cmd: 'status', state, text });
  }
  notify(text) {
    this.helper.send({ cmd: 'notify', text });
  }
  banner(on, text) {
    this.helper.send({ cmd: 'banner', on, text });
  }
  /** 本机确认：who 发起人、session 会话标签 → { allow, minutes } */
  ask(who, session, timeoutSec = 60) {
    const id = `a${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    return new Promise((resolve) => {
      this.asks.set(id, resolve);
      this.helper.send({ cmd: 'ask', id, who, session, timeoutSec });
      // 托盘进程卡死也不能一直等：比对话框多给 10 秒
      setTimeout(
        () => {
          if (this.asks.delete(id)) resolve({ allow: false, minutes: 0 });
        },
        (timeoutSec + 10) * 1000,
      );
    });
  }
  close() {
    this.closed = true;
    this.helper.send({ cmd: 'exit' });
    setTimeout(() => this.helper.kill(), 1000).unref?.();
  }
}
