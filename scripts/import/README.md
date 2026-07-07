# CRM Import — Krayin + Jobber

Script de normalização, deduplicação e classificação de dados para
importação no Scalyns CRM.

## Fluxo

```
Krayin (MySQL via Docker) ──┐
                             ├──► export-krayin.sh ──► CSVs ──┐
                                                              ├──► normalize-and-classify.ts ──► CSVs prontos
Jobber (CSV da JSM) ──────────────────────────────────────────┘         para importar no CRM
```

## Pré-requisitos

- Node 22+
- Acesso ao container MySQL do Krayin na VPS
- CSV exportado do Jobber no computador local
- Projeto Scalyns clonado localmente com `pnpm install`

## Passo a passo

### 1. Exportar dados do Krayin

Na VPS, rode:

```bash
cd /root/scalyns/jsm
chmod +x export-krayin.sh
./export-krayin.sh
```

Isso cria CSVs em `/root/scalyns/jsm/krayin-export/`.

Isso gera arquivos `.tsv` em `/root/scalyns/jsm/krayin-export/`.

Copie a pasta para o computador local (ex: via SCP):

```bash
scp -r root@72.60.173.109:/root/scalyns/jsm/krayin-export ./krayin-export
```

### 2. Copiar CSV do Jobber

Copie o arquivo `Clients_Report_1_of_1_2026-07-01.csv` da pasta
Downloads para o diretório `scripts/import/jobber.csv`.

### 3. Rodar o script

```bash
cd scripts/import
pnpm install
pnpm normalize --krayin ./krayin-export --jobber ./jobber.csv --active-clients ./active-follow-up-clients.txt --output ./output
```

Opções:

| Argumento         | Padrão          | Descrição                              |
|-------------------|-----------------|----------------------------------------|
| `--krayin <dir>`  | obrigatório     | Pasta com CSVs do Krayin              |
| `--jobber <csv>`  | obrigatório     | Caminho do CSV do Jobber              |
| `--output <dir>`  | `./output`      | Pasta de saída                        |
| `--active-clients <txt>` | opcional | Lista de nomes ativos que devem ir para Follow Up |
| `--active-days 45`| `45`            | Dias sem serviço para considerar inativo |

### 4. Importar no CRM

1. Faça login em `https://crm.jsmcleaningsolutions.com`
2. Vá em **Settings > Pipelines** e crie os pipelines:
   - **Follow Up** (para clientes ativos)
   - **Re-engagement** (para leads frios/perdidos)
3. Vá em **Pipeline > Sales** (ou o pipeline desejado)
4. Clique em **Import CSV** e selecione o arquivo gerado:
   - `output/follow-up-import.csv` → importar no pipeline **Follow Up**
   - `output/re-engagement-import.csv` → importar no pipeline **Re-engagement**
5. Mapeie as colunas no modal de import

### 5. Verificar

- Revise `output/duplicate-report.csv` para registros que não foram
  importados por duplicidade
- Confira `output/import-report.json` com o resumo da operação

## Estrutura dos arquivos gerados

| Arquivo                       | Descrição                              |
|-------------------------------|----------------------------------------|
| `follow-up-import.csv`        | Clientes ativos → pipeline Follow Up   |
| `re-engagement-import.csv`    | Leads frios/perdidos → Re-engagement   |
| `duplicate-report.csv`        | Registros ignorados por duplicidade    |
| `import-report.json`          | Estatísticas da normalização           |
