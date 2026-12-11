using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Windows.Forms;

namespace TodaySky
{
    [ComImport]
    [Guid("B92B56A9-8B55-4E14-9A89-0199BBB6F93B")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IDesktopWallpaper
    {
        void SetWallpaper([MarshalAs(UnmanagedType.LPWStr)] string monitor,
            [MarshalAs(UnmanagedType.LPWStr)] string path);
        void GetWallpaper([MarshalAs(UnmanagedType.LPWStr)] string monitor,
            [MarshalAs(UnmanagedType.LPWStr)] out string path);
        void GetMonitorDevicePathAt(uint index, [MarshalAs(UnmanagedType.LPWStr)] out string path);
        void GetMonitorDevicePathCount(out uint count);
        void GetMonitorRECT([MarshalAs(UnmanagedType.LPWStr)] string monitor, out NativeRect rect);
        void SetBackgroundColor(uint color);
        void GetBackgroundColor(out uint color);
        void SetPosition(int position);
        void GetPosition(out int position);
        void SetSlideshow(IntPtr items);
        void GetSlideshow(out IntPtr items);
        void SetSlideshowOptions(int options, uint tick);
        void GetSlideshowOptions(out int options, out uint tick);
        void AdvanceSlideshow([MarshalAs(UnmanagedType.LPWStr)] string monitor, int direction);
        void GetStatus(out uint state);
        void Enable([MarshalAs(UnmanagedType.Bool)] bool enable);
    }

    [StructLayout(LayoutKind.Sequential)]
    internal struct NativeRect
    {
        public int Left, Top, Right, Bottom;
    }

    internal sealed class WallpaperSession : IDisposable
    {
        private readonly IDesktopWallpaper wallpaper;
        private string monitor;
        private string original;
        private string applied;
        private static readonly string RecoveryFile = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "TodaySky", "wallpaper-recovery.txt");

        internal WallpaperSession()
        {
            var clsid = new Guid("C2CF3110-460E-4FC1-B9D0-8A1C0C9CC4BD");
            wallpaper = (IDesktopWallpaper)Activator.CreateInstance(Type.GetTypeFromCLSID(clsid, true));
            if (File.Exists(RecoveryFile))
            {
                var lines = File.ReadAllLines(RecoveryFile);
                if (lines.Length == 4)
                {
                    string current;
                    wallpaper.GetWallpaper(lines[0], out current);
                    if (SamePath(current, lines[2]) || SamePath(current, lines[3]))
                        RestoreBackground(lines[0], lines[1]);
                }
                File.Delete(RecoveryFile);
            }
        }

        internal bool Fill { get { int position; wallpaper.GetPosition(out position); return position == 4; } }

        internal void Apply(string path)
        {
            uint count, state;
            wallpaper.GetMonitorDevicePathCount(out count);
            wallpaper.GetStatus(out state);
            if ((state & 2) != 0)
                throw new InvalidOperationException("Windows 배경이 슬라이드 쇼입니다. 개인 설정 > 배경에서 사진 또는 단색을 선택한 후 다시 적용해 주세요.");

            // The motion overlay already targets the primary display. Match its wallpaper.
            string activeMonitor = null, current;
            for (uint index = 0; index < count; index++)
            {
                string candidate;
                NativeRect bounds;
                wallpaper.GetMonitorDevicePathAt(index, out candidate);
                wallpaper.GetMonitorRECT(candidate, out bounds);
                if (bounds.Left == 0 && bounds.Top == 0 && bounds.Right > 0 && bounds.Bottom > 0)
                {
                    activeMonitor = candidate;
                    break;
                }
            }
            if (activeMonitor == null)
                throw new InvalidOperationException("Windows에서 기본 모니터를 찾지 못했습니다.");
            if (applied != null && !SamePath(monitor, activeMonitor)) Restore();
            wallpaper.GetWallpaper(activeMonitor, out current);
            bool ownWallpaper = applied != null && SamePath(current, applied);
            if (!String.IsNullOrEmpty(current) && !File.Exists(current))
                throw new InvalidOperationException("기존 배경 사진의 위치를 확인할 수 없습니다.");

            string previous = ownWallpaper ? original : current;
            Directory.CreateDirectory(Path.GetDirectoryName(RecoveryFile));
            string pending = RecoveryFile + ".tmp";
            File.WriteAllLines(pending, new string[] {activeMonitor, previous, path, ownWallpaper ? applied : path});
            if (File.Exists(RecoveryFile)) File.Replace(pending, RecoveryFile, null);
            else File.Move(pending, RecoveryFile);
            wallpaper.SetWallpaper(activeMonitor, path);
            monitor = activeMonitor;
            original = previous;
            applied = path;
            string installed;
            wallpaper.GetWallpaper(activeMonitor, out installed);
            if (!SamePath(installed, path))
                throw new InvalidOperationException("Windows가 새 배경 사진을 선택하지 않았습니다.");
        }

        internal void Restore()
        {
            if (applied == null) return;
            string current;
            wallpaper.GetWallpaper(monitor, out current);
            if (SamePath(current, applied))
                RestoreBackground(monitor, original);
            applied = null;
            original = null;
            File.Delete(RecoveryFile);
        }

        private void RestoreBackground(string targetMonitor, string path)
        {
            if (String.IsNullOrEmpty(path)) wallpaper.Enable(false);
            else wallpaper.SetWallpaper(targetMonitor, path);
        }

        private static bool SamePath(string left, string right)
        {
            return String.Equals(left, right, StringComparison.OrdinalIgnoreCase);
        }

        public void Dispose()
        {
            Marshal.FinalReleaseComObject(wallpaper);
        }
    }

    internal static class Shell
    {
        [StructLayout(LayoutKind.Sequential)] private struct Policy { public int state, flags, color, animation; }
        [StructLayout(LayoutKind.Sequential)] private struct Attribute { public int key; public IntPtr data; public IntPtr length; }
        [DllImport("user32.dll", CharSet=CharSet.Unicode)] private static extern IntPtr FindWindow(string name,string caption);
        [DllImport("user32.dll")] private static extern bool SetWindowCompositionAttribute(IntPtr window,ref Attribute data);
        [DllImport("user32.dll")] private static extern bool GetWindowCompositionAttribute(IntPtr window,ref Attribute data);
        [DllImport("user32.dll")] internal static extern IntPtr GetForegroundWindow();
        [DllImport("user32.dll",CharSet=CharSet.Unicode)] private static extern int GetClassName(IntPtr window,System.Text.StringBuilder value,int size);
        [DllImport("user32.dll")] internal static extern bool IsZoomed(IntPtr window);
        private static IntPtr savedHandle;
        private static Policy saved;
        internal static IntPtr TaskbarWindow() { return FindWindow("Shell_TrayWnd",null); }
        private delegate bool EnumWindowsCallback(IntPtr window, IntPtr data);
        [DllImport("user32.dll")] private static extern bool EnumWindows(EnumWindowsCallback callback, IntPtr data);
        [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr window);
        [DllImport("user32.dll")] private static extern bool IsIconic(IntPtr window);
        [DllImport("user32.dll")] private static extern bool GetWindowRect(IntPtr window, out NativeRect bounds);
        [DllImport("dwmapi.dll")] private static extern int DwmGetWindowAttribute(IntPtr window, uint attribute, out uint value, int size);
        private const uint CloakedAttribute = 14;

        private static string WindowClass(IntPtr window)
        {
            var text = new System.Text.StringBuilder(80);
            GetClassName(window, text, text.Capacity);
            return text.ToString();
        }

        internal static bool DesktopVisible(IntPtr weatherWindow)
        {
            string foreground = WindowClass(GetForegroundWindow());
            if (foreground != "Progman" && foreground != "WorkerW") return false;

            Rectangle desktop = Screen.PrimaryScreen.WorkingArea;
            return EnumWindows(delegate(IntPtr window, IntPtr unused)
            {
                if (window == weatherWindow || !IsWindowVisible(window) || IsIconic(window))
                    return true;
                NativeRect bounds;
                if (!GetWindowRect(window, out bounds) ||
                    !desktop.IntersectsWith(Rectangle.FromLTRB(bounds.Left, bounds.Top, bounds.Right, bounds.Bottom)))
                    return true;
                string name = WindowClass(window);
                if (name == "Progman" || name == "WorkerW" || name == "Shell_TrayWnd" || name == "Shell_SecondaryTrayWnd")
                    return true;
                uint cloaked;
                return DwmGetWindowAttribute(window, CloakedAttribute, out cloaked, sizeof(uint)) == 0 && cloaked != 0;
            }, IntPtr.Zero);
        }
        private static bool PolicyIO(IntPtr h,ref Policy value,bool write) {
            int size=Marshal.SizeOf(typeof(Policy));
            IntPtr p=Marshal.AllocHGlobal(size);
            try {
                Marshal.StructureToPtr(value,p,false);
                var a=new Attribute {key=19,data=p,length=new IntPtr(size)};
                if(write)return SetWindowCompositionAttribute(h,ref a);
                if(!GetWindowCompositionAttribute(h,ref a))return false;
                value=(Policy)Marshal.PtrToStructure(p,typeof(Policy));return true;
            } finally {Marshal.FreeHGlobal(p);}
        }
        private const int TransparentGradient = 2;
        private const int BlurBehind = 3;
        private const int AcrylicBlur = 4;
        private static bool MatchPolicy(Policy actual, Policy requested)
        {
            return actual.state == requested.state && (requested.state == BlurBehind || actual.color == requested.color);
        }

        private static bool VerifyPolicy(IntPtr window, Policy policy)
        {
            if (!PolicyIO(window, ref policy, true)) return false;
            var actual = new Policy();
            return PolicyIO(window, ref actual, false) && MatchPolicy(actual, policy);
        }

        internal static string Taskbar(bool enable, bool rain, bool max, bool legacy = false, string materialMode = "auto")
        {
            var window = TaskbarWindow();
            try
            {
                if (!enable)
                {
                    if (savedHandle != IntPtr.Zero && savedHandle == window && !PolicyIO(window, ref saved, true))
                        return "restore-needed";
                    savedHandle = IntPtr.Zero;
                    return "system";
                }
                if (window == IntPtr.Zero || SystemInformation.HighContrast) return "limited";
                if (window != savedHandle)
                {
                    if (!PolicyIO(window, ref saved, false)) return "limited";
                    savedHandle = window;
                }

                int opacity = rain ? (max ? 170 : 115) : (max ? 145 : 75);
                uint tint = rain ? 0x4f3519u : 0xfff2d7u;
                int[] candidates;
                if (legacy && materialMode != "auto")
                    candidates = new int[] {materialMode == "blur" ? BlurBehind : materialMode == "acrylic" ? AcrylicBlur : TransparentGradient};
                else if (legacy)
                    candidates = new int[] {BlurBehind, AcrylicBlur, TransparentGradient};
                else
                    candidates = rain ? new int[] {AcrylicBlur, TransparentGradient} : new int[] {TransparentGradient};

                foreach (int candidate in candidates)
                {
                    var policy = new Policy {
                        state = candidate,
                        flags = candidate == AcrylicBlur ? 0 : 2,
                        color = unchecked((int)(((uint)opacity << 24) | tint))
                    };
                    // Classic DWM blur may normalize the tint. The blur state still applies.
                    var actual = new Policy();
                    if ((PolicyIO(window, ref actual, false) && MatchPolicy(actual, policy)) || VerifyPolicy(window, policy))
                        return candidate == BlurBehind ? "blurred" : candidate == AcrylicBlur ? "acrylic" : "tinted";
                }
                return "limited";
            }
            catch (EntryPointNotFoundException) { return enable ? "limited" : "system"; }
        }
    }

    internal sealed class WeatherOverlay : Form
    {
        internal bool Rain;
        internal bool DrawPuddles;
        private static readonly PointF[] Puddles = {
            new PointF(1190,790), new PointF(1280,841), new PointF(998,885),
            new PointF(1440,832), new PointF(1055,854), new PointF(1320,900)
        };

        private void PaintPuddles(Graphics graphics, double elapsed) {
            var screen = Screen.PrimaryScreen.Bounds;
            double scale = Math.Max(screen.Width / 1672.0, screen.Height / 941.0);
            double left = (screen.Width - 1672 * scale) / 2 + screen.Left - Bounds.Left;
            double top = (screen.Height - 941 * scale) / 2 + screen.Top - Bounds.Top;
            for (int i = 0; i < Puddles.Length; i++) {
                double phase = ((elapsed + i * 461) % 2750) / 1800;
                if (phase > 1) continue;
                float radius = (float)((3 + 18 * phase) * scale);
                float x = (float)(left + Puddles[i].X * scale);
                float y = (float)(top + Puddles[i].Y * scale);
                using (var pen = new Pen(phase < 0.55 ? Color.LightSteelBlue : Color.SlateGray)) {
                    graphics.DrawArc(pen, x-radius, y-radius*.17f, radius*2, radius*.34f, 20, 148);
                }
            }
        }
        internal DateTime MeteorUntil;
        internal WeatherOverlay(){
            FormBorderStyle=FormBorderStyle.None;ShowInTaskbar=false;StartPosition=FormStartPosition.Manual;
            BackColor=Color.Magenta;TransparencyKey=BackColor;TopMost=true;DoubleBuffered=true;
        }
        protected override bool ShowWithoutActivation {get{return true;}}
        protected override CreateParams CreateParams {get{var p=base.CreateParams;p.ExStyle|=0x08000000|0x20|0x80|0x80000;return p;}}
        protected override void OnPaint(PaintEventArgs e){
            base.OnPaint(e);
            double t=Environment.TickCount & Int32.MaxValue;
            if(Rain){
                using(var pen=new Pen(Color.FromArgb(147,174,191))) {
                    for(int i=0;i<64;i++){
                        int y=(int)((i*91+t*(0.24+(i%5)*0.04))%(Height+20));
                        int x=(i*193+Width-y/14)%Width;
                        int length = i % 2 == 0 ? 6 : 13;
                        e.Graphics.DrawLine(pen,x,y,x+1,y-length);
                    }
                }
                if (DrawPuddles) PaintPuddles(e.Graphics,t);
            } else {
                double phase=1-(MeteorUntil-DateTime.UtcNow).TotalSeconds/1.25;
                if(phase<0 || phase>1)return;
                int x=(int)(Width*(.85-phase*.25)),y=(int)(Height*(.09+phase*.19));
                using(var p=new Pen(Color.AliceBlue,2)) e.Graphics.DrawLine(p,x,y,x+45,y-16);
            }
        }
    }

    public static class Host
    {
        [DllImport("user32.dll")]
        private static extern bool SetProcessDPIAware();
        [STAThread]
        public static int Main(string[] args){
            Console.OutputEncoding=new System.Text.UTF8Encoding(false);
            try {
                if(args.Length!=3)throw new ArgumentException("배경 폴더 경로가 필요합니다.");
                SetProcessDPIAware();
                Run(args[0], args[1] == "windows10", args[2]);
                return 0;
            }catch(Exception ex){Console.Error.WriteLine(ex.Message);return 1;}
        }
        private static void Run(string root, bool legacy, string iconBackups){
            var layout = new TaskbarLayout(legacy);
            using(var wallpaper=new WallpaperSession())
            using(var overlay=new WeatherOverlay())
            using(var tick=new Timer())
            {
                var queue=new System.Collections.Concurrent.ConcurrentQueue<string>();
                var input=new System.Threading.Thread(delegate(){
                    try{string line;while((line=Console.ReadLine())!=null)queue.Enqueue(line);}
                    finally{queue.Enqueue("quit");}
                });
                input.IsBackground=true;input.Start();
                bool active=false,rain=false,glass=true,paused=false,lastMax=false;
                DateTime nextMaterial=DateTime.MinValue;
                DateTime nextCheck=DateTime.MinValue, nextStar=DateTime.UtcNow.AddMinutes(4);
                string material="system", mode="clear", alignment="default", materialMode="auto";
                IntPtr previousTaskbar = IntPtr.Zero;
                Action report = delegate {
                    Console.WriteLine("STATE " + mode + " " + (active ? "applied" : "original") + " " + material + " " + alignment);
                };
                Action<bool> applyMaterial = delegate(bool maximized) {
                    bool enable = active && glass;
                    material = Shell.Taskbar(enable,rain,maximized,legacy,materialMode);
                    nextMaterial = DateTime.UtcNow.AddSeconds(2);
                    previousTaskbar = Shell.TaskbarWindow();
                };
                bool desktop=false; DateTime pendingStar=DateTime.MinValue;
                tick.Interval=250;
                tick.Tick+=delegate{
                    string line;
                    while(queue.TryDequeue(out line)){
                        try{
                            if(line=="quit"){Application.ExitThread();return;}

                            if(line=="clear"||line=="rain"){
                                bool fill = wallpaper.Fill;
                                wallpaper.Apply(Path.Combine(root,line+".jpg"));
                                rain=line=="rain";active=true;mode=line;
                                overlay.DrawPuddles=fill;overlay.Rain=rain;
                                pendingStar=DateTime.MinValue;overlay.MeteorUntil=DateTime.MinValue;
                                applyMaterial(lastMax);
                            } else if(line.StartsWith("folder:")){
                                var parts = line.Split(':');
                                var folder = System.Text.Encoding.UTF8.GetString(Convert.FromBase64String(parts[1]));
                                var icon = parts.Length == 3 ? System.Text.Encoding.UTF8.GetString(Convert.FromBase64String(parts[2])) : null;
                                FolderIcons.Change(iconBackups, folder, icon);
                            } else if(line=="restore"){
                                pendingStar=DateTime.MinValue;overlay.MeteorUntil=DateTime.MinValue;
                                wallpaper.Restore();active=false;applyMaterial(false);
                            } else if(line.StartsWith("glass:")){
                                glass=line=="glass:on";applyMaterial(lastMax);
                            } else if(line.StartsWith("material:")){
                                materialMode=line.Substring("material:".Length);
                                applyMaterial(lastMax);
                            } else if(line.StartsWith("paused:")){
                                paused=line=="paused:on";
                                if(paused){pendingStar=DateTime.MinValue;overlay.MeteorUntil=DateTime.MinValue;}
                            }
                            else if(line=="meteor"){
                                if(!active||rain||paused)throw new InvalidOperationException("맑은 오후를 먼저 적용해 주세요.");
                                pendingStar=DateTime.UtcNow.AddSeconds(30);
                            } else throw new InvalidOperationException("알 수 없는 명령입니다.");
                            alignment=layout.Update(active && glass);
                            report();Console.WriteLine("OK");
                        } catch(Exception ex){report();Console.WriteLine("ERR "+ex.Message.Replace("\r"," ").Replace("\n"," "));}
                    }
                    if(DateTime.UtcNow>=nextCheck){
                        nextCheck=DateTime.UtcNow.AddMilliseconds(240);
                        desktop=active && !paused && Shell.DesktopVisible(overlay.Handle);
                        bool max=Shell.IsZoomed(Shell.GetForegroundWindow());
                        if(active && glass && (max!=lastMax || Shell.TaskbarWindow()!=previousTaskbar || (legacy && DateTime.UtcNow >= nextMaterial))) {
                            string previous=material;
                            applyMaterial(max);
                            if(previous!=material)report();
                        }
                        lastMax=max;
                        string newAlignment=layout.Update(active && glass);
                        if (newAlignment!=alignment) {
                            alignment=newAlignment;
                            report();
                        }
                        if(active && !rain && desktop && (pendingStar>DateTime.UtcNow || (!paused && DateTime.UtcNow>nextStar))){
                            pendingStar=DateTime.MinValue;
                            overlay.MeteorUntil=DateTime.UtcNow.AddSeconds(1.25);
                            nextStar=DateTime.UtcNow.AddMinutes(4);
                        }
                    }
                    bool draw=active && desktop && !paused && (rain||DateTime.UtcNow<overlay.MeteorUntil);
                    tick.Interval=draw?50:180;
                    if(draw && Shell.DesktopVisible(overlay.Handle)){
                        overlay.Bounds=Screen.PrimaryScreen.WorkingArea;
                        if(!overlay.Visible)overlay.Show();
                        overlay.Invalidate();
                    } else if(overlay.Visible)overlay.Hide();
                };
                tick.Start();Console.WriteLine("READY");
                try{Application.Run();}
                finally{layout.Restore();Shell.Taskbar(false,false,false);wallpaper.Restore();}
            }
        }
    }
}
