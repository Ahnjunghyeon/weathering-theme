using System;
using System.Runtime.InteropServices;
using System.Windows.Forms;
using Accessibility;

namespace TodaySky
{
    // Windows 10 exposes the pinned/running buttons as a child task list.
    // Measure that list using MSAA and move it inside the existing taskbar.
    internal sealed class TaskbarLayout
    {
        [StructLayout(LayoutKind.Sequential)]
        private struct Point { public int X, Y; }
        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string name, string text);
        [DllImport("user32.dll")]
        private static extern bool GetWindowRect(IntPtr window, out NativeRect rectangle);
        [DllImport("user32.dll")]
        private static extern bool ScreenToClient(IntPtr window, ref Point point);
        [DllImport("user32.dll")]
        private static extern bool SetWindowPos(IntPtr window, IntPtr after, int x, int y, int cx, int cy, uint flags);
        [DllImport("user32.dll")]
        private static extern bool IsWindowVisible(IntPtr window);
        [DllImport("user32.dll")]
        private static extern IntPtr GetParent(IntPtr window);
        [DllImport("oleacc.dll")]
        private static extern int AccessibleObjectFromWindow(IntPtr window, uint objectId, ref Guid iid,
            [MarshalAs(UnmanagedType.Interface)] out IAccessible accessible);
        [DllImport("oleacc.dll")]
        private static extern int AccessibleChildren(IAccessible parent, int start, int count,
            [Out, MarshalAs(UnmanagedType.LPArray, SizeParamIndex = 2)] object[] children, out int received);

        private readonly bool legacy;
        private IntPtr movedList, movedParent;
        private int originalX, requestedX;
        private const uint MoveFlags = 0x0001 | 0x0004 | 0x0010 | 0x0400 | 0x4000;

        internal TaskbarLayout(bool legacy) { this.legacy = legacy; }

        internal string Update(bool enabled)
        {
            if (!legacy) return "default";
            if (!enabled) return Restore() ? "default" : "restore-needed";
            var bar = Shell.TaskbarWindow();
            if (bar == IntPtr.Zero || !IsWindowVisible(bar)) return "waiting";

            var band = FindWindowEx(bar, IntPtr.Zero, "ReBarWindow32", null);
            var parent = band == IntPtr.Zero ? IntPtr.Zero : FindWindowEx(band, IntPtr.Zero, "MSTaskSwWClass", null);
            var list = parent == IntPtr.Zero ? IntPtr.Zero : FindWindowEx(parent, IntPtr.Zero, "MSTaskListWClass", null);
            NativeRect barBounds, parentBounds, listBounds;
            if (list == IntPtr.Zero || !GetWindowRect(bar, out barBounds) ||
                !GetWindowRect(parent, out parentBounds) || !GetWindowRect(list, out listBounds))
                return Restore() ? "limited" : "restore-needed";
            if (barBounds.Right - barBounds.Left <= barBounds.Bottom - barBounds.Top)
                return Restore() ? "vertical" : "restore-needed";
            if (movedList != IntPtr.Zero && movedList != list && !Restore()) return "restore-needed";
            if (parentBounds.Right <= parentBounds.Left || SystemInformation.HighContrast)
                return Restore() ? "limited" : "restore-needed";

            int left, right;
            if (!TryMeasure(list, out left, out right))
                return Restore() ? "waiting" : "restore-needed";

            // Determine the free band before the tray and News and interests.
            int rightEdge = parentBounds.Right;
            foreach (string name in new string[] {"TrayNotifyWnd", "DynamicContent1"})
            {
                var window = FindWindowEx(bar, IntPtr.Zero, name, null);
                NativeRect rectangle;
                if (window != IntPtr.Zero && IsWindowVisible(window) &&
                    GetWindowRect(window, out rectangle) && rectangle.Left > parentBounds.Left)
                    rightEdge = Math.Min(rightEdge, rectangle.Left);
            }

            int width = right - left;
            if (width > rightEdge - parentBounds.Left)
                return Restore() ? "limited" : "restore-needed";
            int desiredLeft = barBounds.Left + (barBounds.Right - barBounds.Left - width) / 2;
            desiredLeft = Math.Max(parentBounds.Left, Math.Min(desiredLeft, rightEdge - width));
            var here = new Point { X = listBounds.Left, Y = listBounds.Top };
            if (!ScreenToClient(parent, ref here)) return "limited";
            int desiredX = here.X + desiredLeft - left;
            if (desiredX < 0) return Restore() ? "limited" : "restore-needed";
            if (Math.Abs(desiredX - here.X) <= 1) return "centered";
            if (movedList == IntPtr.Zero || here.X != requestedX) originalX = here.X;
            if (!SetWindowPos(list, IntPtr.Zero, desiredX, here.Y, 0, 0, MoveFlags)) return "limited";
            movedList = list;
            movedParent = parent;
            requestedX = desiredX;
            return "requested";
        }

        internal bool Restore()
        {
            if (movedList == IntPtr.Zero) return true;
            NativeRect bounds;
            if (GetParent(movedList) == movedParent && GetWindowRect(movedList, out bounds))
            {
                var here = new Point { X = bounds.Left, Y = bounds.Top };
                if (!ScreenToClient(movedParent, ref here)) return false;
                if (here.X == requestedX && !SetWindowPos(movedList, IntPtr.Zero, originalX, here.Y, 0, 0, MoveFlags & ~0x4000u))
                    return false;
            }
            movedList = IntPtr.Zero;
            return true;
        }

        private static bool TryMeasure(IntPtr list, out int left, out int right)
        {
            left = Int32.MaxValue;
            right = Int32.MinValue;
            var iid = typeof(IAccessible).GUID;
            IAccessible accessible;
            if (AccessibleObjectFromWindow(list, unchecked((uint)-4), ref iid, out accessible) < 0 || accessible == null)
                return false;
            try { Measure(accessible, 0, ref left, ref right); }
            catch (COMException) { return false; }
            finally { Marshal.ReleaseComObject(accessible); }
            return right > left;
        }

        private static void Measure(IAccessible parent, int depth, ref int left, ref int right)
        {
            if (depth > 3) return;
            int count = Math.Min(parent.accChildCount, 300);
            if (count <= 0) return;
            var children = new object[count];
            int received;
            if (AccessibleChildren(parent, 0, count, children, out received) < 0) return;
            for (int i = 0; i < received; i++)
            {
                var child = children[i] as IAccessible;
                if (child != null)
                {
                    try { MeasureItem(child, 0, depth, ref left, ref right); }
                    finally { Marshal.ReleaseComObject(child); }
                }
                else if (children[i] is int) MeasureItem(parent, (int)children[i], depth, ref left, ref right);
            }
        }

        private static void MeasureItem(IAccessible item, int id, int depth, ref int left, ref int right)
        {
            object role = item.get_accRole(id);
            if (role is int && ((int)role == 43 || (int)role == 44 || (int)role == 45 || (int)role == 56))
            {
                int x, y, width, height;
                item.accLocation(out x, out y, out width, out height, id);
                if (width <= 0 || height <= 0) return;
                left = Math.Min(left, x);
                right = Math.Max(right, x + width);
            }
            else if (id == 0) Measure(item, depth + 1, ref left, ref right);
        }
    }
}
