import React from 'react';

interface IconProps {
  className?: string;
}

export const SingleBondIcon: React.FC<IconProps> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className={className}>
    <line x1="5" y1="19" x2="19" y2="5" />
  </svg>
);

export const DoubleBondIcon: React.FC<IconProps> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" className={className}>
    <line x1="4.5" y1="16.5" x2="16.5" y2="4.5" />
    <line x1="7.5" y1="19.5" x2="19.5" y2="7.5" />
  </svg>
);

export const TripleBondIcon: React.FC<IconProps> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" className={className}>
    <line x1="3.5" y1="14.5" x2="14.5" y2="3.5" />
    <line x1="6" y1="18" x2="18" y2="6" />
    <line x1="9.5" y1="20.5" x2="20.5" y2="9.5" />
  </svg>
);

export const WedgeUpIcon: React.FC<IconProps> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className}>
    <polygon points="5,19 16.5,4.5 19.5,7.5" />
  </svg>
);

export const DashDownIcon: React.FC<IconProps> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" className={className}>
    <line x1="6" y1="18" x2="7.2" y2="19.2" />
    <line x1="8.4" y1="14.6" x2="10.4" y2="16.6" />
    <line x1="10.8" y1="11.2" x2="13.8" y2="14.2" />
    <line x1="13.2" y1="7.8" x2="17" y2="11.6" />
    <line x1="15.6" y1="4.4" x2="20.2" y2="9" />
  </svg>
);

export const WavyBondIcon: React.FC<IconProps> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className={className}>
    <path d="M5 19 L7 15 L11 17 L12 12 L16 14 L17 9 L19 5" />
  </svg>
);

export const AromaticBondIcon: React.FC<IconProps> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className={className}>
    <line x1="4.5" y1="16.5" x2="16.5" y2="4.5" />
    <line x1="8" y1="19.5" x2="19.5" y2="8" strokeDasharray="2.5 3" />
  </svg>
);

export const ChainIcon: React.FC<IconProps> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className={className}>
    <polyline points="3,15 7.5,9 12,15 16.5,9 21,15" />
  </svg>
);

export const Ring3Icon: React.FC<IconProps> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" className={className}>
    <polygon points="12,5 19.5,18.5 4.5,18.5" />
  </svg>
);

export const Ring4Icon: React.FC<IconProps> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" className={className}>
    <rect x="5.5" y="5.5" width="13" height="13" />
  </svg>
);

export const Ring5Icon: React.FC<IconProps> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" className={className}>
    <polygon points="12,4 20,10 17,19.5 7,19.5 4,10" />
  </svg>
);

export const Ring6Icon: React.FC<IconProps> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" className={className}>
    <polygon points="12,3.5 19.5,7.8 19.5,16.2 12,20.5 4.5,16.2 4.5,7.8" />
  </svg>
);

export const BenzeneIcon: React.FC<IconProps> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinejoin="round" className={className}>
    <polygon points="12,3.5 19.5,7.8 19.5,16.2 12,20.5 4.5,16.2 4.5,7.8" />
    <circle cx="12" cy="12" r="4.3" strokeWidth="1.4" />
  </svg>
);

export const Ring7Icon: React.FC<IconProps> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinejoin="round" className={className}>
    <polygon points="12,3.5 18.6,6.7 20.3,13.8 15.7,19.7 8.3,19.7 3.7,13.8 5.4,6.7" />
  </svg>
);

export const NaphthaleneIcon: React.FC<IconProps> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" className={className}>
    <polygon points="7.5,5.5 12,8 12,16 7.5,18.5 3,16 3,8" />
    <polygon points="16.5,5.5 21,8 21,16 16.5,18.5 12,16 12,8" />
    <circle cx="7.5" cy="12" r="2.3" strokeWidth="1.2" />
    <circle cx="16.5" cy="12" r="2.3" strokeWidth="1.2" />
  </svg>
);
