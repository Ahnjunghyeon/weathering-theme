import "./sky.css";
export const metadata = {
  title: "오늘의 하늘",
  description: "맑은 오후와 비 오는 오후를 오가는 Windows 데스크톱 테마",
};
export default function Layout({ children }) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  );
}
