export interface ProductPrice {
  id: string;
  name: string;
  price: number;
}

export interface OrderItem {
  name: string;
  quantity: number;
  unitPrice?: number;
  totalPrice?: number;
}

export interface Order {
  id: string;
  reference: string;
  customerName?: string;
  items: OrderItem[];
  rawText: string;
  totalAmount?: number;
}

export interface ParsingResult {
  orders: Order[];
}
