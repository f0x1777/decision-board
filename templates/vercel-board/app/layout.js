// Required by the Next.js App Router. The board itself is public/index.html.
export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
