'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useSettingStore } from '../../store/usSettingStore';

type BarSettings = {
  enabled?: boolean;
  text?: string;
  bgColor?: string;
  textColor?: string;
  linkEnabled?: boolean;
  linkUrl?: string;
};

const isExternal = (url: string) => /^https?:\/\//i.test(url);

function BarLink({
  url,
  children,
  className,
}: {
  url: string;
  children: React.ReactNode;
  className: string;
}) {
  return isExternal(url) ? (
    <a href={url} target="_blank" rel="noopener noreferrer" className={className}>
      {children}
    </a>
  ) : (
    <Link href={url} className={className}>
      {children}
    </Link>
  );
}

export default function AnnouncementBars() {
  const settings = useSettingStore((state) => state.settings) as {
    topBar?: BarSettings;
    highlightsBar?: BarSettings;
  } | null;
  const topBar = {
    enabled: false,
    text: '',
    bgColor: '#fff',
    textColor: '#ef4444',
    linkEnabled: false,
    linkUrl: '',
    ...settings?.topBar,
  };
  const highlights = {
    enabled: false,
    text: '',
    bgColor: '#121045',
    textColor: '#fff',
    linkEnabled: false,
    linkUrl: '',
    ...settings?.highlightsBar,
  };
  const containerRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLSpanElement>(null);
  const [marquee, setMarquee] = useState(false);

  useEffect(() => {
    const measure = () =>
      setMarquee(
        Boolean(
          containerRef.current &&
          textRef.current &&
          textRef.current.scrollWidth > containerRef.current.clientWidth,
        ),
      );
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [highlights.text]);

  const topContent = <p className="text-center text-sm font-bold tracking-wide sm:text-xl">{topBar.text}</p>;
  const highlightContent = marquee ? (
    <div className="flex w-max animate-marquee" style={{ animationDuration: '15s' }}>
      <span ref={textRef} className="px-4 text-sm font-bold whitespace-nowrap">
        {highlights.text}
      </span>
      <span aria-hidden="true" className="px-4 text-sm font-bold whitespace-nowrap">
        {highlights.text}
      </span>
    </div>
  ) : (
    <span ref={textRef} className="px-4 text-sm font-bold whitespace-nowrap">
      {highlights.text}
    </span>
  );

  return (
    <>
      {topBar.enabled && topBar.text ? (
        <div style={{ backgroundColor: topBar.bgColor, color: topBar.textColor }} className="px-4 py-2">
          {topBar.linkEnabled && topBar.linkUrl ? (
            <BarLink url={topBar.linkUrl} className="block">
              {topContent}
            </BarLink>
          ) : (
            topContent
          )}
        </div>
      ) : null}
      {highlights.enabled && highlights.text ? (
        <div
          ref={containerRef}
          style={{ backgroundColor: highlights.bgColor, color: highlights.textColor }}
          className={`overflow-hidden border-y border-gold py-2 ${marquee ? 'text-left' : 'text-center'}`}
        >
          {highlights.linkEnabled && highlights.linkUrl ? (
            <BarLink url={highlights.linkUrl} className="block">
              {highlightContent}
            </BarLink>
          ) : (
            highlightContent
          )}
        </div>
      ) : null}
    </>
  );
}
