'use client';

import { Button, type SxProps, type Theme } from '@mui/material';
import DownloadIcon from '@mui/icons-material/Download';
import { PRINTER_SERVICE_DOWNLOAD_URL } from '@/lib/printService';
import { colors } from '@/lib/design-system';

interface PrinterServiceDownloadProps {
  /** Tamanho do botão — `small` junto aos botões de imprimir das telas. */
  size?: 'small' | 'medium';
  /** Rótulo do botão. */
  label?: string;
  /** `sx` extra do MUI, mesclado sobre o estilo padrão. */
  sx?: SxProps<Theme>;
}

/**
 * Botão que baixa o Brinquedoteca Printer Service (zip da rota `/downloads`
 * da API da Brinquedoteca), aberto em nova aba.
 *
 * Exibido no passo ANTES de imprimir a etiqueta — cabeçalho da tela Impressão
 * e junto aos botões de imprimir (Recebimento, Porcionamento, reimpressão no
 * Histórico) — de onde o usuário baixa o serviço quando ele ainda não está
 * instalado na máquina que imprime.
 */
export default function PrinterServiceDownload({
  size = 'medium',
  label = 'Baixar serviço de impressão',
  sx,
}: PrinterServiceDownloadProps) {
  const extraSx = sx ? (Array.isArray(sx) ? sx : [sx]) : [];
  return (
    <Button
      component="a"
      href={PRINTER_SERVICE_DOWNLOAD_URL}
      target="_blank"
      rel="noopener"
      variant="outlined"
      size={size}
      startIcon={<DownloadIcon fontSize={size === 'small' ? 'small' : 'medium'} />}
      sx={[
        { textTransform: 'none', color: colors.gray[700], borderColor: colors.border.default },
        ...extraSx,
      ]}
    >
      {label}
    </Button>
  );
}
