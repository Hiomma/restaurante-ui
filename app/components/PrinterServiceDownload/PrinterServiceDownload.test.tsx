/**
 * Botão de download do serviço de impressão.
 *
 * Aponta para `PRINTER_SERVICE_DOWNLOAD_URL` (rota `/downloads` da API da
 * Brinquedoteca) em nova aba — é ele que o usuário clica no passo anterior
 * à impressão da etiqueta quando o serviço ainda não está instalado.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import PrinterServiceDownload from './PrinterServiceDownload';
import { PRINTER_SERVICE_DOWNLOAD_URL } from '@/lib/printService';

afterEach(cleanup);

describe('PrinterServiceDownload', () => {
  it('links to the service zip in a new tab with the default label', () => {
    render(<PrinterServiceDownload />);

    const link = screen.getByRole('link', { name: 'Baixar serviço de impressão' });
    expect(link.getAttribute('href')).toBe(PRINTER_SERVICE_DOWNLOAD_URL);
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toContain('noopener');
  });

  it('supports a custom label and the small size used next to the print buttons', () => {
    render(<PrinterServiceDownload size="small" label="Baixar" />);

    const link = screen.getByRole('link', { name: 'Baixar' });
    expect(link.className).toContain('MuiButton-sizeSmall');
  });

  it('uses the default download URL (env override falls back to the API route)', () => {
    expect(PRINTER_SERVICE_DOWNLOAD_URL).toMatch(/\/downloads\/brinquedoteca-printer\.zip$/);
  });
});
