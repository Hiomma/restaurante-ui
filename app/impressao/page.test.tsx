/**
 * Tela "Impressão": endereço do serviço + registro de impressoras.
 *
 * '@/lib/queries' e '@/lib/printService' são mockados — o teste é
 * determinístico (sem rede, sem serviço rodando).
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SnackbarProvider } from 'notistack';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/impressao',
}));

const updateMe = vi.fn().mockResolvedValue(undefined);
const fetchPrintersConfig = vi.fn();
const savePrintersConfig = vi.fn();
const testPrinter = vi.fn();

vi.mock('@/lib/queries', () => ({
  useMe: () => ({
    data: {
      _id: 'u1',
      name: 'Dono Teste',
      username: 'dono',
      isEmployee: false,
      company: { name: 'Restaurante Sabor', printerServiceIp: '' },
    },
    isLoading: false,
  }),
  useUpdateMe: () => ({ mutateAsync: updateMe, isPending: false }),
  usePermissionProfile: () => ({ data: undefined, isLoading: false }),
  useUpdatePermissionProfile: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useChangePassword: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

vi.mock('@/lib/printService', () => ({
  PRINTER_SERVICE_DOWNLOAD_URL: 'https://download.test/brinquedoteca-printer.zip',
  downloadPrinterService: vi.fn().mockResolvedValue(undefined),
  resolvePrinterServiceBaseUrl: (host?: string) =>
    host ? `http://${host}:17421` : 'http://127.0.0.1:17421',
  setPrinterServiceHost: vi.fn(),
  checkPrinterServiceHealth: vi.fn().mockResolvedValue(true),
  fetchPrintersConfig: (...args: unknown[]) => fetchPrintersConfig(...args),
  savePrintersConfig: (...args: unknown[]) => savePrintersConfig(...args),
  testPrinter: (...args: unknown[]) => testPrinter(...args),
}));

import ImpressaoPage from './page';

const config = {
  printers: [
    {
      id: 'elgin-i8',
      name: 'Elgin i8',
      class: 'cupom',
      connection: 'local',
      tcpHost: '',
      tcpPort: 9100,
      queueName: '',
      localType: 'usb',
      serialPort: 'COM1',
      baudRate: 9600,
      model: 'i8',
      dpi: 203,
      labelWidthMm: 58,
      labelHeightMm: 50,
      darkness: 10,
      asciiOnly: false,
    },
    {
      id: 'zebra-zd220',
      name: 'Zebra ZD220',
      class: 'etiqueta',
      connection: 'local',
      tcpHost: '',
      tcpPort: 9100,
      queueName: '',
      localType: '',
      serialPort: 'COM1',
      baudRate: 9600,
      model: 'zd220',
      dpi: 203,
      labelWidthMm: 58,
      labelHeightMm: 50,
      darkness: 10,
      asciiOnly: false,
    },
    {
      id: 'elgin-l42pro',
      name: 'Elgin L42 Pro',
      class: 'etiqueta',
      connection: 'network',
      tcpHost: '10.10.10.27',
      tcpPort: 9100,
      queueName: '',
      localType: '',
      serialPort: 'COM1',
      baudRate: 9600,
      model: '',
      dpi: 203,
      labelWidthMm: 58,
      labelHeightMm: 50,
      darkness: 10,
      asciiOnly: false,
    },
  ],
  defaults: { cupom: 'elgin-i8', etiqueta: 'zebra-zd220' },
};

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <SnackbarProvider>
        <ImpressaoPage />
      </SnackbarProvider>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  fetchPrintersConfig.mockResolvedValue(config);
});

describe('Impressão page', () => {
  it('shows the header, the service address field and the printer registry', async () => {
    fetchPrintersConfig.mockResolvedValue(config);
    renderPage();

    expect(screen.getByRole('heading', { name: 'Impressão' })).toBeTruthy();
    expect(
      screen.getByText('Serviço de impressão, impressoras e endereço da rede'),
    ).toBeTruthy();

    // endereço do serviço
    expect(screen.getByLabelText('IP do serviço de impressão')).toBeTruthy();

    // registro carregado: as três impressoras aparecem, com a L42 no IP dela
    // (timeout generoso: sob carga do CI o fetch mockado demora a resolver)
    expect(await screen.findByDisplayValue('Elgin i8', {}, { timeout: 10000 })).toBeTruthy();
    expect(screen.getByDisplayValue('Zebra ZD220')).toBeTruthy();
    expect(screen.getByDisplayValue('Elgin L42 Pro')).toBeTruthy();
    expect(screen.getByDisplayValue('10.10.10.27')).toBeTruthy();

    // padrões por classe e ações
    expect(screen.getByLabelText('Impressora padrão — Etiqueta')).toBeTruthy();
    expect(screen.getByLabelText('Impressora padrão — Cupom')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Adicionar impressora' })).toBeTruthy();
    // nada alterado ainda → Salvar desabilitado
    expect((screen.getByRole('button', { name: 'Salvar alterações' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'Testar serviço' })).toBeTruthy();

    // botão de download do serviço (rota /downloads da API do restaurante,
    // autenticada — vira um fetch com a sessão, não um <a href>)
    const download = screen.getByRole('button', { name: 'Baixar serviço de impressão' });
    expect(download).toBeTruthy();
  });

  it('enables saving after an edit and sends the whole registry back', async () => {
    fetchPrintersConfig.mockResolvedValue(config);
    savePrintersConfig.mockResolvedValue(config);
    renderPage();

    const nameField = await screen.findByDisplayValue('Elgin L42 Pro', {}, { timeout: 10000 });
    fireEvent.change(nameField, { target: { value: 'L42 Pro Rede' } });

    const saveButton = screen.getByRole('button', { name: 'Salvar alterações' }) as HTMLButtonElement;
    expect(saveButton.disabled).toBe(false);
    fireEvent.click(saveButton);

    await waitFor(() => expect(savePrintersConfig).toHaveBeenCalledTimes(1));
    const [sent] = savePrintersConfig.mock.calls[0];
    expect(sent.printers).toHaveLength(3);
    expect(sent.printers.find((p: { id: string }) => p.id === 'elgin-l42pro').name).toBe(
      'L42 Pro Rede',
    );
    expect(sent.defaults).toEqual({ cupom: 'elgin-i8', etiqueta: 'zebra-zd220' });
  });

  it('saves the service IP through PUT /users/me (company completo)', async () => {
    fetchPrintersConfig.mockResolvedValue(config);
    renderPage();

    const ipField = screen.getByLabelText('IP do serviço de impressão');
    fireEvent.change(ipField, { target: { value: '192.168.1.50' } });
    fireEvent.click(screen.getByRole('button', { name: /^Salvar$/ }));

    await waitFor(() => expect(updateMe).toHaveBeenCalledTimes(1));
    expect(updateMe.mock.calls[0][0]).toEqual({
      company: { name: 'Restaurante Sabor', printerServiceIp: '192.168.1.50' },
    });
  });
});
