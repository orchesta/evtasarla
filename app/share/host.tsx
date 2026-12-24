// The two sheets live in their own small tree, so that any page can open them with a call.
import './share.css';
import { signal } from '@preact/signals';
import { render } from 'preact';
import { draft, house } from '../state/house.ts';
import type { ShareData } from './links.ts';
import { PublishSheet } from './Publish.tsx';
import { ShareSheet } from './Share.tsx';

interface View {
  n: number;
  open: boolean;
  data?: ShareData;
}
const view = signal<View>({ n: 0, open: false });
let mounted = false;

function Host() {
  const v = view.value,
    close = () => {
      view.value = { ...view.peek(), open: false };
    };
  return v.data ? (
    <ShareSheet key={v.n} data={v.data} open={v.open} onClose={close} />
  ) : draft.value && house.value ? (
    <PublishSheet key={v.n} open={v.open} onClose={close} />
  ) : null; // the draft was deleted while the closed sheet waited
}

function show(data?: ShareData): void {
  view.value = { n: view.peek().n + 1, open: true, data };
  if (mounted) return;
  mounted = true;
  const box = document.createElement('div');
  document.body.append(box);
  render(<Host />, box);
}

export const publish = () => {
  if (house.peek()) show();
};
export const share = (data: ShareData) => show(data);
