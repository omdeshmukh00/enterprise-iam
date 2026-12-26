import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'IdentityHub Demo Workspace — Type 1 & Type 2 OAuth PKCE Testbed',
  description:
    'Live multi-service OAuth 2.0 + PKCE testbed demonstrating Org A white-label internal auto-SSO and third-party Sign in with IdentityHub flows.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-50 text-slate-900 font-sans antialiased">
        {children}
      </body>
    </html>
  );
}
