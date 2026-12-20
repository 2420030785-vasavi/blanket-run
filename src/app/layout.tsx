import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Blanket Run — Winter Relief Dispatch",
  description:
    "Live serverless winter-relief dispatch across Hyderabad & Delhi powered by Amazon DynamoDB and Amazon Bedrock Nova Lite.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body
        suppressHydrationWarning
        className="bg-slate-50 text-slate-900 antialiased selection:bg-sky-200 selection:text-slate-900"
      >
        {children}
      </body>
    </html>
  );
}
