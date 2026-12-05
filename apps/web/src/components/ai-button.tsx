import { Button } from '@home/ui';
import type { ComponentProps } from 'react';

const AI_OFF = 'Chưa cấu hình khoá AI (Quản trị › Cấu hình AI)';

/**
 * An AI action is always shown; without a configured key it is greyed with the reason. Hiding it made testers on a
 * server without the key report the feature as missing (03/12/2026).
 */
export function AiButton({ ready, ...props }: ComponentProps<typeof Button> & { ready: boolean }) {
  return <Button {...props} disabled={!ready || props.disabled} title={ready ? props.title : AI_OFF} />;
}
