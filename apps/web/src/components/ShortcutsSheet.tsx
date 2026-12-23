import { modKey } from '../lib/format';
import { useUi } from '../lib/uiStore';
import { Modal } from './Modal';

const SHORTCUTS: [string, string][] = [
  [`${modKey} + K`, 'Quick switcher'],
  [`${modKey} + S`, 'Save a named version'],
  [`${modKey} + Alt + M`, 'Comment on the selection'],
  [`${modKey} + Shift + F`, 'Make a flashcard from the selection'],
  ['/', 'Insert a block (slash menu)'],
  ['# ,  - ,  [] ,  1. ,  > ,  ```', 'Markdown shortcuts'],
  [`${modKey} + B / I / U`, 'Bold / italic / underline'],
  ['?', 'Show this sheet'],
];

export function ShortcutsSheet() {
  const { shortcutsOpen, setShortcutsOpen } = useUi();
  if (!shortcutsOpen) return null;
  return (
    <Modal title="Keyboard shortcuts" onClose={() => setShortcutsOpen(false)}>
      <dl className="divide-y divide-hairline">
        {SHORTCUTS.map(([keys, what]) => (
          <div key={what} className="flex items-center justify-between gap-4 py-2.5">
            <dt className="text-sm text-text-2">{what}</dt>
            <dd>
              <kbd className="rounded-md border border-hairline bg-bg px-2 py-0.5 font-mono text-xs">{keys}</kbd>
            </dd>
          </div>
        ))}
      </dl>
    </Modal>
  );
}
