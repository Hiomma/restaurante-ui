/**
 * Tests for the "Porcionamento" page — modal Etiqueta Avulsa.
 *
 * Covered behavior:
 * - The weight field is the TOTAL of the yield ("Peso total (g)"), never
 *   the weight of ONE label: the dialog shows a real-time average hint
 *   (≈ Xg por etiqueta) and the old "Cada etiqueta: X × N = total" text
 *   is gone. The quantity stays clamped to 1–100 for the hint/preview.
 * - Uneven totals are distributed in whole grams so the labels sum to
 *   EXACTLY the total: 10000 / 3 → 3334 + 3333 + 3333 (the first
 *   `remainder` labels get one gram more than `base`).
 * - Each generated stock item AND its entry movement carry that label's
 *   OWN distributed weight (quantity 1), not the typed total; each label
 *   keeps its unique lote.
 * - The post-generation preview shows the total and the per-label average,
 *   and every label row displays the weight that was actually generated.
 * - The "Gerar" button stays disabled without a total > 0 (0 or empty).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, within, waitFor, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SnackbarProvider } from 'notistack';
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider';
import { AdapterDayjs } from '@mui/x-date-pickers/AdapterDayjs';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/portionings',
  useSearchParams: () => new URLSearchParams(),
}));

// Same contract as the real dialog, without html5-qrcode/camera in tests.
vi.mock('../components/QrScannerDialog/QrScannerDialog', async () => {
  const { createElement } = await import('react');
  type QrProps = { open: boolean; onScan: (value: string) => void; onClose: () => void };
  return {
    default: ({ open, onScan, onClose }: QrProps) =>
      open
        ? createElement(
            'div',
            { role: 'dialog', 'aria-label': 'Leitor de QR (mock)' },
            createElement('button', { onClick: () => onScan('AB1234') }, 'scan-mock'),
            createElement('button', { onClick: onClose }, 'close-mock'),
          )
        : null,
  };
});

vi.mock('@/lib/api', () => {
  const products = [
    {
      _id: 'p-loose',
      name: 'FRALDINHA PORCIONADA',
      group: 'Carnes',
      category: 'Porcionado',
      storageMethod: 'Refrigerado',
      shelfLifeDays: 3,
      unit: 'kg',
      allowLooseLabel: true,
    },
    {
      _id: 'p-blocked',
      name: 'QUEIJO',
      group: 'Frios',
      category: 'Materia Prima',
      storageMethod: 'Refrigerado',
      shelfLifeDays: 30,
      unit: 'kg',
      allowLooseLabel: false,
    },
  ];
  /** Itens criados pelo POST /stock-items (peso por etiqueta). */
  const stockItems: Array<Record<string, unknown>> = [];
  /** Movimentos criados pelo POST /stock-movements (entrada por etiqueta). */
  const movements: Array<Record<string, unknown>> = [];
  let seq = 0;
  const api = {
    get: async (url: string) => {
      if (url.startsWith('/products')) return { data: products };
      if (url.startsWith('/portionings')) return { data: [] };
      if (url.startsWith('/employees')) return { data: [] };
      if (url.startsWith('/suppliers')) return { data: [] };
      if (url.startsWith('/movement-destinations')) return { data: [] };
      if (url.startsWith('/users/me')) {
        return { data: { _id: 'u1', name: 'Dono', username: 'dono' } };
      }
      if (url.startsWith('/permission-profiles')) return { data: null };
      return { data: [] };
    },
    post: async (url: string, body: Record<string, unknown>) => {
      if (url === '/stock-items') {
        seq += 1;
        const item = {
          _id: `si-${seq}`,
          qrCode: `QR${seq}`,
          status: 'in_stock',
          ...body,
          // A API devolve o item com `product` aninhado (formato StockItem).
          product: { productId: body.productId, productName: body.productName },
        };
        stockItems.push(item);
        return { data: item };
      }
      if (url === '/stock-movements') {
        movements.push(body);
        return { data: { _id: `mv-${movements.length}`, ...body } };
      }
      return { data: {} };
    },
    put: async () => ({ data: {} }),
    delete: async () => ({ data: {} }),
  };
  return { default: api, __stockItems: stockItems, __movements: movements };
});

import * as apiModule from '@/lib/api';
import PortioningsPage from './page';

const mockApi = apiModule as unknown as {
  __stockItems: Array<Record<string, unknown>>;
  __movements: Array<Record<string, unknown>>;
};

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <LocalizationProvider dateAdapter={AdapterDayjs} adapterLocale="pt-br">
        <SnackbarProvider>
          <PortioningsPage />
        </SnackbarProvider>
      </LocalizationProvider>
    </QueryClientProvider>,
  );
}

/** Opens a MUI (non-native) select and picks an option by accessible name. */
async function pickSelectOption(selectTrigger: HTMLElement, optionName: string) {
  fireEvent.mouseDown(selectTrigger);
  let option: HTMLElement | null = null;
  try {
    option = await screen.findByRole('option', { name: optionName });
  } catch {
    fireEvent.click(selectTrigger);
    option = await screen.findByRole('option', { name: optionName });
  }
  fireEvent.click(option!);
}

/** Trigger of the select whose placeholder text is `placeholder`. */
function selectTrigger(dialog: HTMLElement, placeholder: string): HTMLElement {
  const label = within(dialog).getByText(placeholder);
  const trigger =
    label.closest('[role="combobox"]') ?? label.closest('.MuiSelect-select') ?? label;
  return trigger as HTMLElement;
}

/** Opens the "Etiqueta Avulsa" dialog and fills product + destino. */
async function openLooseDialog() {
  fireEvent.click(await screen.findByRole('button', { name: 'Etiqueta Avulsa' }));
  const dialog = await screen.findByRole('dialog');
  await pickSelectOption(selectTrigger(dialog, 'Selecione o produto'), 'FRALDINHA PORCIONADA');
  await pickSelectOption(selectTrigger(dialog, 'Selecione o destino'), 'Salão');
  return dialog;
}

/** The two number fields of the dialog: [peso total, quantidade]. */
function weightAndQtyInputs(dialog: HTMLElement): HTMLInputElement[] {
  return within(dialog).getAllByRole('spinbutton') as HTMLInputElement[];
}

beforeEach(() => {
  mockApi.__stockItems.length = 0;
  mockApi.__movements.length = 0;
});

afterEach(() => {
  cleanup();
});

describe('Etiqueta Avulsa — peso TOTAL com distribuição', () => {
  it('campo é "Peso total (g)" e mostra a média por etiqueta em tempo real', async () => {
    renderPage();
    const dialog = await openLooseDialog();

    // Rótulo novo; o antigo "Peso (g)" (peso de UMA etiqueta) sumiu.
    expect(within(dialog).getByText(/Peso total \(g\)/)).toBeTruthy();
    expect(within(dialog).queryByText(/^Peso \(g\)/)).toBeNull();

    const [totalInput, qtyInput] = weightAndQtyInputs(dialog);

    // Total 1000 / 1 etiqueta → média igual ao total.
    fireEvent.change(totalInput, { target: { value: '1000' } });
    expect(within(dialog).getByText(/≈ 1000g por etiqueta/)).toBeTruthy();

    // 1000 / 3 → média fracionada (nada é multiplicado pelo total).
    fireEvent.change(qtyInput, { target: { value: '3' } });
    expect(
      within(dialog).getByText(/≈ 333\.33g por etiqueta \(distribuído em 3 etiquetas\)/),
    ).toBeTruthy();

    fireEvent.change(totalInput, { target: { value: '10000' } });
    expect(
      within(dialog).getByText(/≈ 3333\.33g por etiqueta \(distribuído em 3 etiquetas\)/),
    ).toBeTruthy();

    // Quantidade é CLOMPADA em 1–100 no preview (500 vira 100).
    fireEvent.change(qtyInput, { target: { value: '500' } });
    expect(
      within(dialog).getByText(/≈ 100g por etiqueta \(distribuído em 100 etiquetas\)/),
    ).toBeTruthy();

    // O texto antigo de "peso por etiqueta × quantidade" não existe mais.
    expect(within(dialog).queryByText(/Cada etiqueta: \d/)).toBeNull();
  });

  it('total que não divide: 10000/3 → 3334 + 3333 + 3333 (soma exata)', async () => {
    renderPage();
    const dialog = await openLooseDialog();
    const [totalInput, qtyInput] = weightAndQtyInputs(dialog);
    fireEvent.change(totalInput, { target: { value: '10000' } });
    fireEvent.change(qtyInput, { target: { value: '3' } });

    fireEvent.click(within(dialog).getByRole('button', { name: 'Gerar 3 Etiquetas Avulsas' }));

    await waitFor(() => expect(mockApi.__stockItems).toHaveLength(3));
    const weights = mockApi.__stockItems.map((i) => i.weightGrams);
    // `remainder` (= 1) primeira etiqueta com 1g a mais; soma = 10000 exato.
    expect(weights).toEqual([3334, 3333, 3333]);
    expect((weights as number[]).reduce((a, b) => a + b, 0)).toBe(10000);

    // Cada etiqueta mantém lote PRÓPRIO (e o QR vem da API).
    const lotes = mockApi.__stockItems.map((i) => i.lote);
    expect(new Set(lotes).size).toBe(3);

    // Movimento de ENTRADA por etiqueta: quantity 1 com o peso DA etiqueta.
    await waitFor(() => expect(mockApi.__movements).toHaveLength(3));
    expect(mockApi.__movements.map((m) => m.weightGrams)).toEqual([3334, 3333, 3333]);
    mockApi.__movements.forEach((m) => {
      expect(m.quantity).toBe(1);
      expect(m.movementType).toBe('entry');
    });

    // Preview: total + média por etiqueta… (aguarda o diálogo fechar —
    // enquanto o modal está aberto a página fica aria-hidden).
    expect(await screen.findByText(/total 10000g/)).toBeTruthy();
    expect(screen.getByText(/≈ 3333\.33g por etiqueta/)).toBeTruthy();

    // …e cada linha de etiqueta com o peso que FOI GERADO (não o total).
    expect(screen.getByText('FRALDINHA PORCIONADA — 3334g')).toBeTruthy();
    expect(screen.getAllByText('FRALDINHA PORCIONADA — 3333g')).toHaveLength(2);
  });

  it('total que divide exato distribui o mesmo peso em todas', async () => {
    renderPage();
    const dialog = await openLooseDialog();
    const [totalInput, qtyInput] = weightAndQtyInputs(dialog);
    fireEvent.change(totalInput, { target: { value: '3000' } });
    fireEvent.change(qtyInput, { target: { value: '3' } });

    // Média inteira sai sem casas decimais.
    expect(within(dialog).getByText(/≈ 1000g por etiqueta/)).toBeTruthy();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Gerar 3 Etiquetas Avulsas' }));

    await waitFor(() => expect(mockApi.__stockItems).toHaveLength(3));
    expect(mockApi.__stockItems.map((i) => i.weightGrams)).toEqual([1000, 1000, 1000]);
    expect(mockApi.__movements.map((m) => m.weightGrams)).toEqual([1000, 1000, 1000]);
    expect(await screen.findByText(/total 3000g/)).toBeTruthy();
  });

  it('botão fica desabilitado sem peso total > 0', async () => {
    renderPage();
    const dialog = await openLooseDialog();
    const generate = within(dialog).getByRole('button', {
      name: 'Gerar Etiqueta Avulsa',
    }) as HTMLButtonElement;
    expect(generate.disabled).toBe(true);

    const [totalInput] = weightAndQtyInputs(dialog);

    // Zero não é peso válido.
    fireEvent.change(totalInput, { target: { value: '0' } });
    expect(generate.disabled).toBe(true);

    fireEvent.change(totalInput, { target: { value: '-5' } });
    expect(generate.disabled).toBe(true);

    fireEvent.change(totalInput, { target: { value: '250' } });
    expect(generate.disabled).toBe(false);
    // Nada foi gerado ainda.
    expect(mockApi.__stockItems).toHaveLength(0);
  });
});
