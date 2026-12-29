export interface ReceiptItem {
  name: string;
  qty: number;
  price: number;
  total: number;
}

export interface ReceiptData {
  /** Judul nota di bawah header toko, mis. "NOTA PEMBELIAN". */
  title?: string;
  store?: { name?: string; address?: string; phone?: string };
  invoiceNo?: string;
  date?: string;
  cashier?: string;
  customer?: string;
  /** Label baris kasir & pelanggan (default "Kasir" / "Pelanggan"). */
  cashierLabel?: string;
  customerLabel?: string;
  items: ReceiptItem[];
  subtotal?: number;
  discount?: number;
  tax?: number;
  total?: number;
  paid?: number;
  change?: number;
  /** Sisa tagihan (piutang) — ditampilkan bila > 0. */
  remaining?: number;
  /** Saldo hutang pelanggan (semua faktur) — hanya untuk pelanggan dari data master. */
  totalDebt?: number;
  /** Keterangan transaksi. */
  note?: string;
  /** Status pembayaran, mis. "Lunas" / "Hutang". */
  status?: string;
  footer?: string;
}
