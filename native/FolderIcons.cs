using System;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;

namespace TodaySky
{
    internal static class FolderIcons
    {
        [DllImport("shell32.dll", CharSet=CharSet.Unicode)]
        private static extern void SHChangeNotify(uint change, uint flags, string path, IntPtr unused);

        private static string BackupPath(string root, string folder)
        {
            using (var sha = SHA256.Create())
            {
                byte[] digest = sha.ComputeHash(Encoding.UTF8.GetBytes(folder.ToUpperInvariant()));
                return Path.Combine(root, BitConverter.ToString(digest).Replace("-", "") + ".txt");
            }
        }

        internal static void Change(string root, string folder, string icon)
        {
            folder = Path.GetFullPath(folder);
            if (folder.Length <= Path.GetPathRoot(folder).Length)
                throw new InvalidOperationException("드라이브 전체 대신 그 안의 폴더를 선택해 주세요.");
            folder = folder.TrimEnd(Path.DirectorySeparatorChar);
            string backup = BackupPath(root, folder);
            if (icon == null && !File.Exists(backup)) return;
            var folderAttributes = File.GetAttributes(folder);
            if ((folderAttributes & FileAttributes.Directory) == 0 ||
                (folderAttributes & FileAttributes.ReparsePoint) != 0)
                throw new InvalidOperationException("실제 폴더를 선택해 주세요.");

            string ini = Path.Combine(folder, "desktop.ini");
            bool exists = File.Exists(ini);
            var attributes = exists ? File.GetAttributes(ini) : FileAttributes.Normal;
            if ((attributes & FileAttributes.ReparsePoint) != 0)
                throw new InvalidOperationException("연결된 desktop.ini는 변경할 수 없습니다.");
            byte[] current = exists ? File.ReadAllBytes(ini) : new byte[0];

            string[] journal = File.Exists(backup) ? File.ReadAllLines(backup) : null;
            if (journal != null && (journal.Length != 7 || journal[0] != "TodaySky1"))
                throw new InvalidOperationException("폴더 아이콘 복원 기록을 읽을 수 없습니다.");

            if (journal != null)
            {
                bool isOriginal = exists == (journal[1] == "yes") &&
                    current.SequenceEqual(Convert.FromBase64String(journal[4]));
                bool isOurs = exists && (current.SequenceEqual(Convert.FromBase64String(journal[5])) || current.SequenceEqual(Convert.FromBase64String(journal[6])));
                if (!isOriginal && !isOurs)
                    throw new InvalidOperationException("폴더 설정이 다른 프로그램에서 바뀌었습니다.");
            }

            if (icon == null)
            {
                if (journal == null) return;
                if (journal[1] == "yes")
                    WriteIni(ini, Convert.FromBase64String(journal[4]), (FileAttributes)Int32.Parse(journal[2]));
                else if (exists) { File.SetAttributes(ini, FileAttributes.Normal); File.Delete(ini); }
                var original = (FileAttributes)Int32.Parse(journal[3]);
                File.SetAttributes(folder, (folderAttributes & ~FileAttributes.ReadOnly) | (original & FileAttributes.ReadOnly));
                File.Delete(backup);
            }
            else
            {
                if (!File.Exists(icon)) throw new FileNotFoundException("폴더 아이콘 파일을 찾을 수 없습니다.");
                if (journal == null) journal = new string[] {
                    "TodaySky1", exists ? "yes" : "no", ((int)attributes).ToString(),
                    ((int)folderAttributes).ToString(), Convert.ToBase64String(current), "", ""
                };
                byte[] next = BuildIni(Convert.FromBase64String(journal[4]), icon);
                if (exists && current.SequenceEqual(next) && (folderAttributes & FileAttributes.ReadOnly) != 0 &&
                    (attributes & (FileAttributes.Hidden | FileAttributes.System)) == (FileAttributes.Hidden | FileAttributes.System)) return;
                journal[6] = Convert.ToBase64String(current);
                journal[5] = Convert.ToBase64String(next);
                Directory.CreateDirectory(root);
                string pending = backup + ".tmp";
                File.WriteAllLines(pending, journal);
                if (File.Exists(backup)) File.Replace(pending, backup, null);
                else File.Move(pending, backup);

                WriteIni(ini, next, attributes | FileAttributes.Hidden | FileAttributes.System);
                File.SetAttributes(folder, folderAttributes | FileAttributes.ReadOnly);
            }
            SHChangeNotify(0x2000, 0x1005, folder, IntPtr.Zero);
        }

        private static byte[] BuildIni(byte[] previous, string icon)
        {
            string text;
            using (var reader = new StreamReader(new MemoryStream(previous), Encoding.Default, true))
                text = reader.ReadToEnd();
            var section = new Regex(@"^\[\.ShellClassInfo\][^\S\r\n]*(?:\r?\n|$)(?<body>[\s\S]*?)(?=^\[|\z)",
                RegexOptions.IgnoreCase | RegexOptions.Multiline);
            string setting = "IconResource=" + icon + ",0\r\n";
            if (section.IsMatch(text))
                text = section.Replace(text, match =>
                {
                    string body = Regex.Replace(match.Groups["body"].Value,
                        @"^[ \t]*(IconResource|IconFile|IconIndex)[ \t]*=[^\r\n]*(\r?\n|$)", "",
                        RegexOptions.IgnoreCase | RegexOptions.Multiline);
                    return "[.ShellClassInfo]\r\n" + setting + body;
                }, 1);
            else
                text = "[.ShellClassInfo]\r\n" + setting + "\r\n" + text;
            return Encoding.Unicode.GetPreamble().Concat(Encoding.Unicode.GetBytes(text)).ToArray();
        }

        private static void WriteIni(string ini, byte[] contents, FileAttributes attributes)
        {
            // Replacing an existing hidden/system file requires a writable destination.
            string temp = Path.Combine(Path.GetDirectoryName(ini), ".today-sky-" + Guid.NewGuid().ToString("N") + ".tmp");
            File.WriteAllBytes(temp, contents);
            bool existed = File.Exists(ini);
            FileAttributes before = existed ? File.GetAttributes(ini) : FileAttributes.Normal;
            try
            {
                if (existed)
                {
                    File.SetAttributes(ini, FileAttributes.Normal);
                    File.Replace(temp, ini, null);
                }
                else File.Move(temp, ini);
                File.SetAttributes(ini, attributes);
            }
            catch
            {
                if (existed && File.Exists(ini)) File.SetAttributes(ini, before);
                throw;
            }
            finally { if (File.Exists(temp)) File.Delete(temp); }
        }
    }
}
