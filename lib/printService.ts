import type { LabelData } from '@/app/components/LabelPreview/LabelPreview';
import api from './api';

/**
 * Serviço de impressão local compartilhado (Brinquedoteca + Restaurante).
 *
 * O endpoint `POST /print/etiqueta` imprime a etiqueta NATIVAMENTE na
 * impressora de etiquetas (ZPL — Zebra ZD220, Elgin L42 Pro, ...) com o MESMO
 * conteúdo que aparece no navegador. A UI usa o resultado apenas como sinal:
 *
 * - `true`  → TODAS as etiquetas foram confirmadas pelo serviço; pula o
 *   `window.print()` do navegador (já saíram na impressora).
 * - `false` → serviço fora do ar, resposta inesperada ou erro; a chamada cai
 *   no fallback do navegador, inalterado.
 *
 * O endereço do serviço vem de `company.printerServiceIp` (tela Impressão,
 * salvo em `PUT /users/me`); vazio = localhost — mesmo padrão da Brinquedoteca.
 */
export const PRINTER_SERVICE_DEFAULT_BASE_URL = 'http://127.0.0.1:17421';

/** Nome do arquivo salvo no computador do usuário. */
export const PRINTER_SERVICE_DOWNLOAD_FILENAME = 'brinquedoteca-printer.zip';

/**
 * URL do zip do serviço — rota `/downloads` DESTA API (a Brinquedoteca expõe o
 * mesmo endpoint para os usuários dela; cada app serve o zip para a própria
 * sessão). A rota exige JWT, por isso o download é um fetch autenticado.
 * Sobrescrevível com `NEXT_PUBLIC_PRINTER_DOWNLOAD_URL`.
 */
export const PRINTER_SERVICE_DOWNLOAD_URL =
  process.env.NEXT_PUBLIC_PRINTER_DOWNLOAD_URL?.trim() ||
  `${(process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000').replace(
    /\/+$/,
    '',
  )}/downloads/${PRINTER_SERVICE_DOWNLOAD_FILENAME}`;

/**
 * Baixa o instalador do serviço de impressão.
 *
 * `GET /downloads/...` exige SESSÃO (JWT) — um `<a href>` não envia o
 * `Authorization`, então o axios busca o zip como blob (com o token da
 * sessão) e o salvamento é disparado por um link temporário.
 */
export async function downloadPrinterService(): Promise<void> {
  const response = await api.get(PRINTER_SERVICE_DOWNLOAD_URL, {
    responseType: 'blob',
  });
  const href = URL.createObjectURL(response.data as Blob);
  const link = document.createElement('a');
  link.href = href;
  link.download = PRINTER_SERVICE_DOWNLOAD_FILENAME;
  link.click();
  // O clique já foi disparado; liberar a URL na hora pode cortar o download.
  setTimeout(() => URL.revokeObjectURL(href), 0);
}

/** Host configurado pelo LoggedLayout a partir de `me.company.printerServiceIp`. */
let configuredHost: string | undefined;

/**
 * Normaliza o host do serviço para uma base URL:
 * `192.168.1.50` → `http://192.168.1.50:17421`, `host:8080` → `http://host:8080`,
 * `http://...` (ou com caminho) → como está. Vazio → localhost.
 */
export function resolvePrinterServiceBaseUrl(host?: string): string {
  const value = (host ?? '').trim().replace(/\/+$/, '');
  if (!value) return PRINTER_SERVICE_DEFAULT_BASE_URL;
  if (/^https?:\/\//i.test(value)) return value;
  const authority = value.includes('/') ? value.slice(0, value.indexOf('/')) : value;
  // Com porta explícita ou com caminho, é uma URL completa; senão porta padrão.
  if (value.includes('/') || /:\d+$/.test(authority)) return `http://${value}`;
  return `http://${value}:17421`;
}

/** Configura o host do serviço (chamado pelo LoggedLayout com o `useMe`). */
export function setPrinterServiceHost(host?: string): void {
  configuredHost = (host ?? '').trim() || undefined;
}

/** Base URL efetiva do serviço (configurada ou localhost). */
export function getPrinterServiceBaseUrl(): string {
  return resolvePrinterServiceBaseUrl(configuredHost);
}

/** Health rápido: não segura o clique do usuário por muito tempo. */
const HEALTH_TIMEOUT_MS = 800;
/** Imprimir na Zebra (montar ZPL + enviar) é mais lenta que um health check. */
const PRINT_TIMEOUT_MS = 10000;

/** Corpo aceito por POST /print/etiqueta — datas em ISO (o serviço formata). */
interface EtiquetaPayload {
  empresa: string;
  produto: string;
  conservacao: string;
  pesoGramas: number;
  /** Unidade do produto no cadastro: 'kg' (padrão) ou 'l' → sai em ml. */
  unidade?: 'kg' | 'l';
  recebimento: string;
  validade: string;
  lote?: string;
  responsavel?: string;
  consumoDias?: number;
  qrCode: string;
  quantidade: number;
}

/**
 * Mapeia o `LabelData` da tela para o contrato do serviço.
 * Exportado para o teste de contrato (`unidade` precisa sair no JSON).
 */
export function toEtiquetaPayload(label: LabelData): EtiquetaPayload {
  return {
    empresa: label.companyName,
    produto: label.productName,
    conservacao: label.storage,
    pesoGramas: label.weightGrams,
    unidade: label.unit,
    recebimento: label.recebimentoDate,
    validade: label.expiryDate,
    lote: label.lote,
    responsavel: label.responsavel,
    consumoDias: label.consumeAfterOpeningDays,
    qrCode: label.qrCode,
    quantidade: 1,
  };
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    // Serviço loopback que aceita qualquer origem: fetch simples, `mode: cors`
    // e sem credentials (nenhum cookie/token local é enviado para ele).
    return await fetch(url, { ...init, mode: 'cors', signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/** Health primeiro: só seguimos se responder for o serviço da brinquedoteca. */
async function isServiceAvailable(base?: string): Promise<boolean> {
  try {
    const resp = await fetchWithTimeout(
      `${base ?? getPrinterServiceBaseUrl()}/health`,
      { method: 'GET' },
      HEALTH_TIMEOUT_MS,
    );
    if (!resp.ok) return false;
    const data = (await resp.json()) as { status?: string; service?: string };
    return data.service === 'brinquedoteca-printer';
  } catch {
    return false;
  }
}

/**
 * Imprime as etiquetas no serviço nativo (Zebra ZD220), uma requisição por
 * etiqueta (`quantidade: 1`).
 *
 * Retorna `true` SOMENTE quando todas as respostas forem `{ ok: true }`;
 * qualquer exceção, timeout ou resultado não-ok retorna `false` para que a
 * chamada siga o fallback do navegador (`window.print()`).
 */
export async function printEtiquetasNativas(labels: LabelData[]): Promise<boolean> {
  // Em teste nunca falamos com a rede: o comportamento do app (fallback para
  // window.print()) fica idêntico ao de antes.
  if (process.env.NODE_ENV === 'test') return false;
  if (typeof fetch === 'undefined') return false;
  if (!labels || labels.length === 0) return false;

  try {
    if (!(await isServiceAvailable())) return false;

    for (const label of labels) {
      const resp = await fetchWithTimeout(
        `${getPrinterServiceBaseUrl()}/print/etiqueta`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(toEtiquetaPayload(label)),
        },
        PRINT_TIMEOUT_MS,
      );
      // 400 (payload inválido) ou qualquer outro erro → fallback.
      if (!resp.ok) return false;
      const result = (await resp.json()) as { ok?: boolean };
      if (!result.ok) return false;
    }
    return true;
  } catch {
    return false;
  }
}

/** Sonda de saúde exportada para a tela de Impressão. */
export async function checkPrinterServiceHealth(base?: string): Promise<boolean> {
  if (typeof fetch === 'undefined') return false;
  return isServiceAvailable(base);
}

// ---- Registro de impressoras (GET/PUT /config/printers do serviço) ----

/** Classe de design: etiqueta (ZPL) ou cupom (ESC/POS). */
export type PrinterClass = 'etiqueta' | 'cupom';
/** Conexão: rede (TCP/IP, com IP) ou local (USB/fila do Windows). */
export type PrinterConnection = 'network' | 'local';

/** Entrada do registro de impressoras — espelho do PrinterEntry do serviço. */
export interface PrinterEntry {
  id: string;
  name: string;
  class: PrinterClass;
  connection: PrinterConnection;
  tcpHost: string;
  tcpPort: number;
  /** Etiqueta + local: fila do Windows (USB). */
  queueName: string;
  /** Cupom + local: 'usb' | 'serial' | '' (= usb). */
  localType: string;
  serialPort: string;
  baudRate: number;
  model: string;
  /** Mídia da etiqueta (ZPL). */
  dpi: number;
  labelWidthMm: number;
  labelHeightMm: number;
  darkness: number;
  /**
   * Deslocamento da origem em mm (^LH). Positivo empurra o conteúdo para a
   * direita — usa quando a borda esquerda da mídia não cai no dot 0 do
   * printhead e a coluna esquerda sai cortada (guia/calibração da L40/L42).
   * Opcional: um serviço ainda não atualizado responde sem elas.
   */
  offsetXMm?: number;
  offsetYMm?: number;
  asciiOnly: boolean;
}

export interface PrintersConfig {
  printers: PrinterEntry[];
  /** Impressora padrão por classe (`etiqueta` | `cupom` → id). */
  defaults: Record<string, string>;
}

export interface PrinterTestResult {
  ok: boolean;
  error?: string | null;
  destino: string;
}

/** Config/sonda são mais lentas que o health (o teste TCP pode levar ~2s). */
const CONFIG_TIMEOUT_MS = 8000;

async function configFetch(path: string, init?: RequestInit, base?: string): Promise<Response> {
  return fetchWithTimeout(
    `${base ?? getPrinterServiceBaseUrl()}${path}`,
    {
      ...init,
      headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    },
    CONFIG_TIMEOUT_MS,
  );
}

function serviceError(status: number, body: unknown): Error {
  const error = (body as { error?: string } | null)?.error;
  return new Error(error ?? `Serviço de impressão respondeu ${status}`);
}

/** Lê o registro de impressoras (`GET /config/printers`). */
export async function fetchPrintersConfig(base?: string): Promise<PrintersConfig> {
  const resp = await configFetch('/config/printers', undefined, base);
  const body = await resp.json().catch(() => null);
  if (!resp.ok) throw serviceError(resp.status, body);
  return body as PrintersConfig;
}

/** Grava o registro inteiro (`PUT /config/printers`); 400 → Error com a mensagem. */
export async function savePrintersConfig(
  config: PrintersConfig,
  base?: string,
): Promise<PrintersConfig> {
  const resp = await configFetch(
    '/config/printers',
    { method: 'PUT', body: JSON.stringify(config) },
    base,
  );
  const body = await resp.json().catch(() => null);
  if (!resp.ok) throw serviceError(resp.status, body);
  return body as PrintersConfig;
}

/** Botão "Testar": sonda a impressora (TCP/fila/DLL) sem imprimir. */
export async function testPrinter(printer: PrinterEntry, base?: string): Promise<PrinterTestResult> {
  const resp = await configFetch(
    '/config/printers/test',
    { method: 'POST', body: JSON.stringify(printer) },
    base,
  );
  const body = await resp.json().catch(() => null);
  if (!resp.ok) throw serviceError(resp.status, body);
  return body as PrinterTestResult;
}
