# restaurante-ui

Frontend do **SIETIMA** — porcionamento, estoque e etiquetas de um restaurante. Next.js 16 (App Router) + React 19, MUI + Tailwind, TanStack Query.

## Commands

- `npm run dev` — dev server (Turbopack); a API espera a UI em `http://localhost:3001` (CORS padrão da API).
- `npx vitest run` — testes (`npm test` roda em watch). Testes ficam junto do código: `app/<tela>/page.test.tsx` e `lib/*.test.ts`.
- `npm run lint` / `npm run build`.
- `NEXT_PUBLIC_API_URL` aponta para a API (padrão `http://localhost:3000`) — `lib/api.ts`.

## Layout

- `app/<tela>/page.tsx` — uma tela por rota: dashboard (`app/page.tsx`), cadastros, products, portionings, movements, stock, stock-movements, history, reports, agenda, receiving, employees, login. Não há camada de serviços: as telas falam com `lib/queries.ts` (hooks React Query) e, pontualmente, com `lib/api.ts` direto.
- `app/components/` — `NavigationRail` (menu + filtro de permissões), `LoggedLayout` (AppBar), `LabelPreview` (etiqueta + impressão), `ResponsiveTable`/`ResponsiveTabs` (mobile).
- `lib/` — `api.ts` (axios com Bearer do localStorage), `queries.ts` (React Query), `permissions.ts` (`useAccess`), `printService.ts` (Zebra via printer-service), `design-system/`, `session.ts`, `utils.ts`, `validation.ts`.

## Conventions

- **Permissões**: `useAccess()` só esconde/bloqueia a interface — a API aplica as mesmas travas. `EMPLOYEE_PERMISSION_DEFAULTS` em `lib/permissions.ts` é o espelho de `EMPLOYEE_DEFAULTS` em `restaurante-api/src/permission-profiles/permission-profiles.service.ts`: mudar os dois.
- **Erros de sessão**: 401 encerra a sessão e redireciona para `/login`; 403 é falta de permissão e **não** pode derrubar a sessão (`lib/api.ts`).
- **Impressão**: `lib/printService.ts` posta para o printer-service (`http://127.0.0.1:17421`) e, se ele falhar, cai no `window.print()` — os dois caminhos precisam continuar funcionando. Contrato do endpoint em `lib/printService.test.ts`. O botão **"Baixar serviço de impressão"** (`app/components/PrinterServiceDownload`) baixa o zip com um fetch autenticado (`downloadPrinterService()` em `lib/printService.ts` — a rota `/downloads` exige JWT, então não é um `<a href>`) a partir de `PRINTER_SERVICE_DOWNLOAD_URL` (default = rota `/downloads` da API do restaurante, sobrescrevível com `NEXT_PUBLIC_PRINTER_DOWNLOAD_URL`); ele aparece no cabeçalho da tela Impressão e junto aos botões de imprimir (Recebimento, Porcionamento nos dois previews, reimpressão no Histórico) — é de lá que o usuário baixa o serviço quando ele ainda não está instalado.
- **Celular é alvo de primeiro uso**: o sistema é usado no dia a dia no telefone — use `ResponsiveTable`/`ResponsiveTabs` em vez de tabelas crus, e teste a tela estreita.
- **Pesos**: sempre exibidos na unidade do cadastro do produto (`kg` | `l`, com `ml` nas etiquetas) — não fixe gramas na tela.

## Agent skills

### Issue tracker

Issues live in GitHub Issues at Hiomma/restaurante-ui. See `docs/agents/issue-tracker.md`.

### Triage labels

Default vocabulary: needs-triage, needs-info, ready-for-agent, ready-for-human, wontfix. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout (`GLOSSARY.md` + `docs/adr/` at repo root). See `docs/agents/domain.md`.

### Design system

Visual identity + component standards: `docs/design-system.md`. Reach it before any UI work — colors, typography, logo, buttons/cards/chips/tables, new screen. Code side: `lib/design-system/` (`tokens.ts` values, `theme.ts` MUI theme).

Applied app-wide: Montserrat + SIETIMA palette in the theme, logo assets in `public/` (sidebar, AppBar, login, favicon), every color consumed as `colors.*` — hex literals live only in `tokens.ts` (plus `globals.css` print rules).
