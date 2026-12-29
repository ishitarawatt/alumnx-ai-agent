import type { ReactNode } from "react";

const Icon = ({ children, size = 22 }: { children: ReactNode; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
);

export const BackIcon = () => <Icon><path d="M15 5l-7 7 7 7" /></Icon>;
export const PlusIcon = () => <Icon><path d="M12 5v14M5 12h14" /></Icon>;
export const ClipIcon = () => <Icon><path d="M20 11.5l-8.200 8.200a5 5 0 0 1-7.100-7.100l8.600-8.600a3.400 3.400 0 0 1 4.800 4.800l-8.500 8.500a1.700 1.700 0 0 1-2.400-2.400l7.500-7.500" /></Icon>;
export const SendIcon = () => <Icon><path d="M4 12l16-7.500-5 15-3.500-5.500zM11.500 14L20 4.500" /></Icon>;
export const CloseIcon = () => <Icon><path d="M6 6l12 12M18 6L6 18" /></Icon>;
export const TrashIcon = () => <Icon size={18}><path d="M4 7h16M9 7V4.500h6V7M6.500 7l.8 12.500h9.400L17.500 7" /></Icon>;
export const PersonIcon = () => <Icon><circle cx="12" cy="8.500" r="3.700" /><path d="M4.800 20c.8-3.700 3.700-5.700 7.200-5.700s6.400 2 7.200 5.700" /></Icon>;
export const FileIcon = () => <Icon><path d="M7 3.500h7l4.500 4.500v12.500H7a1.500 1.500 0 0 1-1.500-1.500V5A1.500 1.500 0 0 1 7 3.500zM14 3.500V8h4.500M9 13h6M9 16.500h4" /></Icon>;
export const PinIcon = () => <Icon size={14}><path d="M12 21s6.500-5.700 6.500-11a6.500 6.500 0 0 0-13 0c0 5.300 6.500 11 6.500 11z" /><circle cx="12" cy="10" r="2.200" /></Icon>;
export const ArrowIcon = () => <Icon size={16}><path d="M7 17L17 7M9 7h8v8" /></Icon>;

export const Ticks = ({ state }: { state: "sent" | "read" }) => (
  <svg className={`ticks ${state}`} width="17" height="11" viewBox="0 0 17 11" fill="none" stroke="currentColor" strokeWidth="1.500" strokeLinecap="round" strokeLinejoin="round" role="img" aria-label={state === "read" ? "Read" : "Sent"}>
    <path d="M1 6l3 3 6.500-7.500" />
    {state === "read" && <path d="M7.500 8.500L8 9l6.800-7.500" />}
  </svg>
);
