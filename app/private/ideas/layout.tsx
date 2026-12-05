import type { Metadata } from 'next';
import { Inter } from 'next/font/google';

const inter = Inter({ subsets: ['latin'], display: 'swap' });

export const metadata: Metadata = {
  title: 'Ideas',
  robots: { index: false, follow: false },
};

export default function IdeasLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className={`${inter.className} min-h-screen bg-[#090a0e] text-[#f4f6fb] antialiased`} style={{ colorScheme: 'dark' }}>
      {children}
    </div>
  );
}
