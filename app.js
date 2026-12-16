import express from "express";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import dotenv from "dotenv";
import { fileURLToPath } from "node:url";
import { whatsappRoutes } from "./services/whatsapp/production.js";

import healthRoutes from "./routes/health.routes.js";
import productRoutes from "./routes/product.routes.js";
import warehouseRoutes from "./routes/warehouse.routes.js";
import stockRoutes from "./routes/stock.routes.js";
import packagingRoutes from "./routes/packaging.routes.js";
import customerRoutes from "./routes/customer.routes.js";
import supplierRoutes from "./routes/supplier.routes.js";
import purchaseInvoiceRoutes from "./routes/purchaseInvoice.routes.js";
import purchaseOrderRoutes from "./routes/purchaseOrder.routes.js";
import invoiceRoutes from "./routes/invoice.routes.js";
import homeDeliveryRoutes from "./routes/homeDelivery.routes.js";
import invoicePdfRoutes from "./routes/invoicePdf.routes.js";
import paymentRoutes from "./routes/payment.routes.js";
import budgetRoutes from "./routes/budget.routes.js";
import dashboardRoutes from "./routes/dashboard.routes.js";
import expenseRoutes from "./routes/expense.routes.js";
import accountRoutes from "./routes/account.routes.js";
import journalEntryRoutes from "./routes/journalEntry.routes.js";
import accountingReportRoutes from "./routes/accountingReport.routes.js";
import accountingSettingsRoutes from "./routes/accountingSettings.routes.js";
import reportRoutes from "./routes/report.routes.js";
import aiRoutes from "./routes/ai.routes.js";
import aiScoringRoutes from "./routes/aiScoring.routes.js";
import kabotRoutes from "./routes/kabot.routes.js";
import companyKnowledgeRoutes from "./routes/companyKnowledge.routes.js";
import productionRoutes from "./routes/production.routes.js";
import authRoutes from "./routes/auth.routes.js";
import auditRoutes from "./routes/audit.routes.js";
import analyticsRoutes from "./routes/analytics.routes.js";
import { optionalAuthenticate } from "./middlewares/auth.middleware.js";
import { notFoundHandler, errorHandler } from "./middlewares/errorHandler.js";

dotenv.config();

const app = express();

app.use(
  cors({
    origin: process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(",") : "*",
    credentials: true
  })
);

app.use(helmet({ contentSecurityPolicy: { directives: { imgSrc: ["'self'", "data:", "blob:"] } } }));
app.use(morgan("dev"));
app.use(express.json({ limit: "10mb", verify: (req, res, buffer) => {
  if (req.originalUrl.split('?')[0] === '/api/whatsapp/webhook') req.rawBody = Buffer.from(buffer);
} }));
app.use(express.urlencoded({ extended: true }));
app.use(optionalAuthenticate);
app.get('/api/whatsapp/session', (req, res) => res.json({ demo: false }));
app.use('/api/whatsapp', whatsappRoutes);
app.use('/whatsapp', express.static(fileURLToPath(new URL('./public/whatsapp/', import.meta.url))));

app.get("/", (req, res) => {
  res.status(200).json({
    success: true,
    message: "Bienvenue sur l'API de gestion KIVU AGRO BIO"
  });
});

app.use("/api/health", healthRoutes);
app.use("/api/auth", authRoutes);
app.use("/api/audit", auditRoutes);
app.use("/api/analytics", analyticsRoutes);
app.use("/api/products", productRoutes);
app.use("/api/warehouses", warehouseRoutes);
app.use("/api/stock", stockRoutes);
app.use("/api/packaging", packagingRoutes);
app.use("/api/customers", customerRoutes);
app.use("/api/suppliers", supplierRoutes);
app.use("/api/purchase-invoices", purchaseInvoiceRoutes);
app.use("/api/purchase-orders", purchaseOrderRoutes);
app.use("/api/invoices", invoiceRoutes);
app.use("/api/home-deliveries", homeDeliveryRoutes);
app.use("/api/invoices", invoicePdfRoutes);
app.use("/api/payments", paymentRoutes);
app.use("/api/budgets", budgetRoutes);
app.use("/api/dashboard", dashboardRoutes);
app.use("/api/expenses", expenseRoutes);
app.use("/api/accounts", accountRoutes);
app.use("/api/journal-entries", journalEntryRoutes);
app.use("/api/accounting-reports", accountingReportRoutes);
app.use("/api/accounting-settings", accountingSettingsRoutes);
app.use("/api/reports", reportRoutes);
app.use("/api/ai", aiRoutes);
app.use("/api/ai-scoring", aiScoringRoutes);
app.use("/api/kabot", kabotRoutes);
app.use("/api/company-knowledge", companyKnowledgeRoutes);
app.use("/api/production", productionRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

export default app;
