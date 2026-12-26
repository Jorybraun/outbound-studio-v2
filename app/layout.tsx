import "@xyflow/react/dist/style.css";
import "./globals.css";
export const metadata = {
  title: "Outbound Studio · Workflows",
  description: "Discover companies and inspect the evidence.",
};
export default function Root({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
