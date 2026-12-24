import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { Suspense } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { quietLazy } from './quietLazy';

afterEach(cleanup);
const show = (Part: ReturnType<typeof quietLazy<{ name: string }>>) =>
  render(
    <Suspense fallback="…">
      <Part name="Ana" />
    </Suspense>,
  );

describe('quietLazy', () => {
  it('shows the part once its chunk arrives', async () => {
    show(quietLazy(async () => ({ default: ({ name }: { name: string }) => <p>Hola {name}</p> })));

    expect(await screen.findByText('Hola Ana')).toBeDefined();
  });

  it('shows nothing, and breaks nothing, when the chunk cannot be downloaded', async () => {
    const { container } = show(quietLazy(async () => Promise.reject(new Error('offline'))));

    await waitFor(() => expect(container.textContent).toBe(''));
  });
});
