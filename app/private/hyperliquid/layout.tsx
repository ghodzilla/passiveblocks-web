import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Paper desk',
  robots: { index: false, follow: false },
};

export default function HyperliquidLayout({ children }: { children: React.ReactNode }) {
  return children;
}
