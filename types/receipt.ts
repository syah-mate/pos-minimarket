export interface ReceiptItem {
  name: string;
  qty: number;
  price: number;
  total: number;
}

export interface ReceiptData {
  store?: { name?: string; address?: string; phone?: string };
  invoiceNo?: string;
  date?: string;
  cashier?: string;
  customer?: string;
  items: ReceiptItem[];
  subtotal?: number;
  discount?: number;
  tax?: number;
  total?: number;
  paid?: number;
  change?: number;
  /** Sisa tagihan (piutang) — ditampilkan bila > 0. */
  remaining?: number;
  /** Status pembayaran, mis. "Lunas" / "Hutang". */
  status?: string;
  footer?: string;
}
