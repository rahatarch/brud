# Built with BrudOS

Applications built directly on BrudOS by the BrudOS team.

---

## Cresco

> *"We built it once—the way we always built software. BrudOS made it AI-compatible."*

**Live Demo:** <https://cresco.akkharlabs.com/>  
**Built by:** [Rahat Hasan](https://github.com/rahatarch)

[![Cresco Financial Dashboard](assets/cresco-ui.png)](https://cresco.akkharlabs.com/)

### Overview
Cresco is a full multi-user, multi-currency (**BDT** & **USD**) financial and project management platform. Its business logic was written once as a standard web application, and BrudOS made the entire application AI-compatible automatically—letting an AI Financial Assistant operate the same features with built-in security and boundaries.

### Features
- **Unified Net Worth & Totals:** View total Net Worth, earnings, expenses, and savings converted into your chosen display currency (**BDT** or **USD**) without hiding any accounts or transactions.
- **Live Exchange Rate Caching:** Automatically fetches live USD-to-BDT exchange rates and caches them platform-wide for 24 hours, with a manual refresh option in Settings.
- **Interactive Charts & Global Search:** Monthly Cashflow Area Chart, Allocation Donut Chart, and global search across accounts, clients, projects, invoices, and transactions with desktop and mobile navigation.
- **Accounts & Transfers:** Create, edit, and archive multi-currency accounts (Bank, Cash, Mobile Bank, Card, or Other) in BDT or USD, inspect full account history, and run same-currency account-to-account transfers.
- **Earnings, Expenses & Public/Private Splits:** Track income linked to accounts, clients, and projects with customizable public/private splits (default 70% public / 30% private), log categorized expenses, and void/restore entries with automatic balance reversal.
- **Clients & Contacts:** Manage a client directory with company names, notes, and multiple contact channels (Email, Phone, WhatsApp, Telegram) with a primary contact marker.
- **Projects & Milestones:** Track projects (*Planned*, *In Progress*, *Completed*, *Paid*, *Cancelled*) with milestone budgets, automatic percentage shares, automatic status sync, and one-click project payment/invoice settlement.
- **Invoices & PDF Export:** Create standalone or project/milestone-linked invoices with sequential numbering, lifecycle tracking (*Unpaid*, *Paid*, *Void*), one-click settlement, and formatted PDF invoice downloads.
- **Savings & Goals:** Create BDT or USD savings goals, deposit/withdraw from matching-currency accounts, and track completion percentages and allocation history.
- **AI Financial Assistant:** Streamed conversational ledger assistant that answers financial questions and performs real actions (logging earnings, expenses, clients, projects, or invoices) from natural language, with saved chat history and custom AI provider presets.
- **Multi-User Isolation, Admin & Exports:** Strict per-user isolation across all ledgers and AI chats, admin role/preset/usage-limit controls, shareable read-only public earnings views (excluding private allocations), and full **CSV** / **JSON** exports.

### How BrudOS Helps Cresco
- **Built Once, AI-Ready Everywhere:** Cresco was written as a normal financial application. Rather than rebuilding a separate AI backend or duplicating business logic, BrudOS made the whole application AI-compatible automatically.
- **Full-App AI Control with Built-In Boundaries:** The AI Financial Assistant can inspect ledgers and perform real actions across accounts, earnings, expenses, clients, projects, milestones, invoices, and savings goals—governed by built-in permission boundaries without custom glue code.
