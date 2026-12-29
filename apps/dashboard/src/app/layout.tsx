import type { Metadata } from 'next';
import '@identityhub/ui/src/tokens.css';
import './globals.css';
import { AuthProvider } from '@/context/AuthContext';
import { ToastProvider } from '@identityhub/ui';

export const metadata: Metadata = {
  title: 'IdentityHub — Developer Dashboard',
  description:
    'Multi-tenant B2B Organization Suites, Consumer OAuth 2.0 applications, Connected Applications, MFA, and Session Management.',
  icons: {
    icon: '/brand/identityhub-icon.png',
    apple: '/brand/identityhub-icon.png',
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[#F6F6F6] text-[#18181B] font-sans antialiased">
        <ToastProvider>
          <AuthProvider>{children}</AuthProvider>
        </ToastProvider>
      </body>
    </html>
  );
}
