# Continuous Improvement Management

[Português (Brasil)](README.pt-BR.md) · [Automated checks](https://github.com/pedrodenadai29/continuous-improvement-management/actions) · [Visual portfolio](https://github.com/pedrodenadai29/pedrodenadai29/blob/main/docs/portfolio-previews.md)

## Overview

Web application for consolidating continuous improvement initiatives and tracking action status, performance indicators and outcomes by plant, sector, class and responsible role. Public frontend demonstration; integrated features require an authorized data service.

## Features

- Management dashboards, filters, spreadsheet import and initiative lookup.
- Savings, points and status indicators; breakdowns by plant, sector, class and responsible person.
- Rankings, exportable reports and supporting images.
- Analyst, manager and audit-manager profiles; inactivity-based session expiry.

## Visual demonstration

The integrated dashboard requires an authorized data-service setup. A standalone screenshot has not been verified; no production data will be used for the public gallery.

## Technology stack

HTML, CSS, JavaScript, Supabase JS, PostgreSQL, SheetJS/XLSX, browser storage, chart and export libraries.

## Installation and usage

Requires a modern browser and an authorized Supabase project. On Windows, use `iniciar-servidor-facchini-multissistemas.bat`. Copy `config.example.js` to `config.js`, configure `SUPABASE_URL` and the public/publishable key, and validate RLS and permissions. Keep the local configuration outside Git.

## Data, security and limitations

The operational spreadsheet and contributor records are excluded. Use authorized, minimized data only. Frontend role controls do not replace database authorization or RLS. Never use service-role credentials in the browser. Do not treat a frontend preview as integrated acceptance testing.

## Project documentation

[Project context](PROJECT_CONTEXT.md) · [Changelog](CHANGELOG.md) · [Security](SECURITY.md)

The original Portuguese documentation is preserved in [README.pt-BR.md](README.pt-BR.md), including additional configuration details and limitations.
