import React, { useState, useEffect, useCallback } from 'react';
import { 
  Upload, 
  FileText, 
  Plus, 
  Trash2, 
  Calculator, 
  Settings, 
  ChevronRight, 
  AlertCircle,
  CheckCircle2,
  Loader2,
  Search,
  Download
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { useDropzone } from 'react-dropzone';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { parseOrders } from './services/geminiService';
import { Order, ProductPrice, OrderItem } from './types';

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const DEFAULT_PRICES: ProductPrice[] = [
  { id: '1', name: 'TUTX 一代通用彈', price: 150 },
  { id: '2', name: 'SP2 彈', price: 180 },
  { id: '3', name: 'ILIA 6500口', price: 450 },
  { id: '4', name: 'HUYA 虎牙 一代蛋', price: 120 },
  { id: '5', name: 'ILIA布紋', price: 500 },
  { id: '6', name: 'RELX Smash Go 12000', price: 600 },
  { id: '7', name: 'TROY特洛伊 彈', price: 160 },
  { id: '8', name: 'LANA 拉娜 彈', price: 140 },
  { id: '9', name: 'SP2 9000口', price: 550 },
  { id: '10', name: 'RELX 8000口', price: 520 },
  { id: '11', name: 'CHILL ｜8 大容量｜ 8800口', price: 580 },
  { id: '12', name: 'HTA 黑桃', price: 300 },
  { id: '13', name: 'DIYA 叮啞 一代主機', price: 800 },
  { id: '14', name: 'DIYA 叮啞 一代 彈', price: 150 },
];

export default function App() {
  const [inputText, setInputText] = useState('');
  const [isParsing, setIsParsing] = useState(false);
  const [orders, setOrders] = useState<Order[]>([]);
  const [prices, setPrices] = useState<ProductPrice[]>(() => {
    const saved = localStorage.getItem('product_prices');
    return saved ? JSON.parse(saved) : DEFAULT_PRICES;
  });
  const [activeTab, setActiveTab] = useState<'input' | 'results' | 'settings'>('input');
  const [searchTerm, setSearchTerm] = useState('');
  const [isExporting, setIsExporting] = useState(false);
  const [isGoogleAuth, setIsGoogleAuth] = useState(!!localStorage.getItem('google_tokens'));
  const [isSyncing, setIsSyncing] = useState(false);
  const [lastExportUrl, setLastExportUrl] = useState<string | null>(null);
  const [customerName, setCustomerName] = useState(() => localStorage.getItem('customer_name') || '');
  const [isNameModalOpen, setIsNameModalOpen] = useState(!localStorage.getItem('customer_name'));

  useEffect(() => {
    localStorage.setItem('customer_name', customerName);
    // If name is cleared, force modal open
    if (!customerName) {
      setIsNameModalOpen(true);
    }
  }, [customerName]);

  useEffect(() => {
    checkAuthStatus();
  }, []);

  const getAuthHeaders = () => {
    const tokens = localStorage.getItem('google_tokens');
    if (!tokens) return {};
    // Ensure it's a valid JSON string
    try {
      JSON.parse(tokens);
      return { 
        'x-google-tokens': tokens,
        'x-goog-tokens': tokens 
      };
    } catch (e) {
      console.error("Local tokens are invalid JSON, clearing...");
      localStorage.removeItem('google_tokens');
      return {};
    }
  };

  const checkAuthStatus = async () => {
    try {
      const res = await fetch('/api/auth/status', {
        headers: getAuthHeaders()
      });
      const data = await res.json();
      setIsGoogleAuth(data.isAuthenticated);
      if (!data.isAuthenticated) {
        localStorage.removeItem('google_tokens');
      }
    } catch (e) {
      console.error("Auth check failed", e);
    }
  };

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      // Basic origin check for safety
      if (!event.origin.includes('run.app') && !event.origin.includes('localhost')) return;
      
      if (event.data?.type === 'OAUTH_AUTH_SUCCESS') {
        console.log("OAuth Success Message Received", event.data);
        if (event.data.tokens) {
          const tokensStr = typeof event.data.tokens === 'object' 
            ? JSON.stringify(event.data.tokens) 
            : event.data.tokens;
          
          localStorage.setItem('google_tokens', tokensStr);
          console.log("Tokens stored in localStorage:", tokensStr.substring(0, 20) + "...");
          
          // Re-verify immediately
          checkAuthStatus();
        }
        setIsGoogleAuth(true);
        alert('Google 帳號連接成功！');
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, []);

  const handleGoogleConnect = async () => {
    try {
      const redirectUri = `${window.location.origin}/auth/callback`;
      const res = await fetch(`/api/auth/url?redirectUri=${encodeURIComponent(redirectUri)}`);
      const { url } = await res.json();
      console.log("Opening OAuth URL:", url);
      window.open(url, 'google_oauth', 'width=600,height=700');
    } catch (e) {
      console.error(e);
      alert('無法取得授權網址');
    }
  };

  const handleExportToSheets = async () => {
    if (orders.length === 0) {
      alert('目前沒有可匯出的訂單資料。');
      return;
    }
    if (!isGoogleAuth) {
      handleGoogleConnect();
      return;
    }

    setIsExporting(true);
    setLastExportUrl(null);
    try {
      const res = await fetch('/api/export-to-sheets', {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          ...getAuthHeaders()
        },
        body: JSON.stringify({ orders, customerName })
      });
      
      const data = await res.json();
      
      if (res.status === 401) {
        setIsGoogleAuth(false);
        localStorage.removeItem('google_tokens');
        alert('登入已過期，請重新連接 Google 帳號。');
        handleGoogleConnect();
        return;
      }

      if (res.ok && data.url) {
        setLastExportUrl(data.url);
        // Try to open, but don't fail if blocked
        const newWindow = window.open(data.url, '_blank');
        if (!newWindow || newWindow.closed || typeof newWindow.closed === 'undefined') {
          alert('匯出成功！但分頁被瀏覽器攔截了，請點擊下方的「開啟雲端總表」連結。');
        }
      } else {
        throw new Error(data.details || data.error || '匯出失敗');
      }
    } catch (e: any) {
      console.error(e);
      alert(`匯出失敗: ${e.message}`);
    } finally {
      setIsExporting(false);
    }
  };

  const fetchPricesFromGoogle = async () => {
    if (!isGoogleAuth) {
      handleGoogleConnect();
      return;
    }
    setIsSyncing(true);
    try {
      const res = await fetch(`/api/price-list?customerName=${encodeURIComponent(customerName)}`, {
        headers: getAuthHeaders()
      });
      const data = await res.json();
      if (res.status === 401) {
        setIsGoogleAuth(false);
        localStorage.removeItem('google_tokens');
        handleGoogleConnect();
        return;
      }
      if (data.prices && data.prices.length > 0) {
        setPrices(data.prices);
        alert('價格表已從 Google 雲端同步成功！');
      } else {
        alert('雲端尚未有價格表，請先儲存目前的價格表到雲端。');
      }
    } catch (e) {
      console.error(e);
      alert('同步失敗');
    } finally {
      setIsSyncing(false);
    }
  };

  const savePricesToGoogle = async () => {
    if (!isGoogleAuth) {
      handleGoogleConnect();
      return;
    }
    setIsSyncing(true);
    try {
      const res = await fetch('/api/price-list', {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          ...getAuthHeaders()
        },
        body: JSON.stringify({ prices, customerName })
      });
      const data = await res.json();
      if (res.status === 401) {
        setIsGoogleAuth(false);
        localStorage.removeItem('google_tokens');
        handleGoogleConnect();
        return;
      }
      if (data.success) {
        alert('價格表已成功儲存至 Google 雲端！');
      }
    } catch (e) {
      console.error(e);
      alert('儲存失敗');
    } finally {
      setIsSyncing(false);
    }
  };

  useEffect(() => {
    localStorage.setItem('product_prices', JSON.stringify(prices));
  }, [prices]);

  const onDrop = useCallback((acceptedFiles: File[]) => {
    const file = acceptedFiles[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (e) => {
        const text = e.target?.result as string;
        setInputText(text);
      };
      reader.readAsText(file);
    }
  }, []);

  const { getRootProps, getInputProps, isDragActive } = useDropzone({ 
    onDrop,
    accept: { 'text/plain': ['.txt', '.csv'] },
    multiple: false
  } as any);

  const handleParse = async () => {
    if (!inputText.trim()) return;
    setIsParsing(true);
    try {
      const result = await parseOrders(inputText);
      const enrichedOrders = result.orders.map(order => {
        const withTotal = calculateOrderTotal(order, prices);
        return { ...withTotal, customerName: customerName || order.customerName };
      });
      setOrders(enrichedOrders);
      setActiveTab('results');
    } catch (error: any) {
      console.error(error);
      alert(error.message || '解析失敗，請重試。');
    } finally {
      setIsParsing(false);
    }
  };

  const calculateOrderTotal = (order: Order, priceList: ProductPrice[]): Order => {
    let total = 0;
    const enrichedItems = order.items.map(item => {
      const bestMatch = findBestPriceMatch(item.name, priceList);
      const unitPrice = bestMatch ? bestMatch.price : 0;
      const itemTotal = unitPrice * item.quantity;
      total += itemTotal;
      return { ...item, unitPrice, totalPrice: itemTotal };
    });
    return { ...order, items: enrichedItems, totalAmount: total };
  };

  const findBestPriceMatch = (itemName: string, priceList: ProductPrice[]) => {
    if (!itemName || priceList.length === 0) return null;

    // 1. Normalize function to strip noise and standardize terms
    const normalize = (str: string) => {
      return str.toLowerCase()
        // Convert full-width to half-width
        .replace(/[\uff01-\uff5e]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
        // Remove all non-alphanumeric and non-Chinese characters
        .replace(/[^\w\u4e00-\u9fa5]/g, '')
        // Remove common "noise" words
        .replace(/(一次性|拋棄式|通用|一代|二代|三代|四代|五代|主機|套裝|系列|正品|原裝|現貨|特價|優惠|送|顏色|隨機|口味|混搭|自選|煙彈|彈|電子煙|口數|口)/g, '')
        // Standardize terms
        .replace(/煙彈/g, '彈')
        .replace(/電子煙/g, '');
    };

    const target = normalize(itemName);
    if (!target) return null;

    let bestEntry = null;
    let maxScore = 0;

    for (const entry of priceList) {
      const entryName = normalize(entry.name);
      if (!entryName || entryName.length < 2) continue;

      let score = 0;

      // A. Exact match after normalization
      if (target === entryName) {
        score = 1.0;
      }
      // B. Inclusion match (High priority)
      else if (target.includes(entryName) || entryName.includes(target)) {
        const overlap = Math.min(target.length, entryName.length) / Math.max(target.length, entryName.length);
        score = 0.85 + (overlap * 0.14);
      }
      // C. Keyword match (Check if core brand/model keywords exist)
      else {
        const entryChars = entryName.split('');
        let matchCount = 0;
        for (const char of entryChars) {
          if (target.includes(char)) matchCount++;
        }
        const matchRatio = matchCount / entryName.length;
        if (matchRatio > 0.8) {
          score = 0.7 + (matchRatio * 0.2);
        } else {
          score = matchRatio;
        }
      }

      if (score > maxScore) {
        maxScore = score;
        bestEntry = entry;
      }
    }

    // Threshold: 0.4 is usually safe
    return maxScore > 0.4 ? bestEntry : null;
  };

  const addPriceRow = () => {
    setPrices([...prices, { id: Date.now().toString(), name: '', price: 0 }]);
  };

  const updatePriceRow = (id: string, field: keyof ProductPrice, value: string | number) => {
    setPrices(prices.map(p => p.id === id ? { ...p, [field]: value } : p));
  };

  const deletePriceRow = (id: string) => {
    setPrices(prices.filter(p => p.id !== id));
  };

  const filteredPrices = prices.filter(p => 
    p.name.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const totalRevenue = orders.reduce((sum, order) => sum + (order.totalAmount || 0), 0);

  return (
    <div className="min-h-screen flex flex-col">
      {/* Customer Name Modal */}
      <AnimatePresence>
        {isNameModalOpen && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          >
            <motion.div 
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              className="bg-white rounded-3xl p-8 max-w-md w-full shadow-2xl border border-zinc-100"
            >
              <div className="flex flex-col items-center text-center space-y-4">
                <div className="w-16 h-16 bg-zinc-900 rounded-2xl flex items-center justify-center">
                  <Calculator className="w-8 h-8 text-white" />
                </div>
                <h2 className="text-2xl font-bold text-zinc-900">歡迎使用 AI 訂單計算器</h2>
                <p className="text-zinc-500">請輸入您的客戶名稱或代號，這將用於建立您的專屬雲端總表與價格表。</p>
                
                <div className="w-full pt-4">
                  <input 
                    type="text"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && customerName.trim()) {
                        setIsNameModalOpen(false);
                      }
                    }}
                    placeholder="例如：CHEN"
                    className="w-full px-4 py-4 rounded-2xl border-2 border-zinc-100 focus:border-zinc-900 focus:ring-0 outline-none transition-all text-center text-xl font-bold tracking-widest placeholder:text-zinc-300"
                    autoFocus
                  />
                </div>

                <div className="flex flex-col w-full gap-2">
                  <button 
                    onClick={() => {
                      if (customerName.trim()) {
                        setIsNameModalOpen(false);
                      } else {
                        alert('請輸入名稱');
                      }
                    }}
                    className="w-full bg-zinc-900 text-white py-4 rounded-2xl font-bold hover:bg-zinc-800 transition-all shadow-lg shadow-zinc-200"
                  >
                    開始使用
                  </button>
                  {localStorage.getItem('customer_name') && (
                    <button 
                      onClick={() => setIsNameModalOpen(false)}
                      className="w-full py-2 text-zinc-400 text-sm font-medium hover:text-zinc-600 transition-colors"
                    >
                      取消
                    </button>
                  )}
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Header */}
      <header className="bg-white border-b border-zinc-200 sticky top-0 z-10">
        <div className="max-w-7xl mx-auto px-4 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 bg-zinc-900 rounded-lg flex items-center justify-center">
              <Calculator className="w-5 h-5 text-white" />
            </div>
            <div className="flex flex-col">
              <h1 className="font-bold text-lg tracking-tight leading-none">AI 訂單計算器</h1>
              <button 
                onClick={() => setIsNameModalOpen(true)}
                className={cn(
                  "text-[10px] font-bold uppercase tracking-wider flex items-center gap-1 mt-0.5 transition-colors",
                  customerName 
                    ? "text-zinc-400 hover:text-zinc-600" 
                    : "text-red-500 hover:text-red-600 animate-pulse"
                )}
              >
                {customerName ? `客戶：${customerName}` : "尚未設置客戶名稱"} <Settings className="w-2 h-2" />
              </button>
            </div>
          </div>

          <div className="hidden md:flex items-center gap-3 mr-4">
            {isGoogleAuth ? (
              <div className="flex items-center gap-2 px-3 py-1.5 bg-emerald-50 text-emerald-700 rounded-full border border-emerald-100">
                <div className="w-2 h-2 bg-emerald-500 rounded-full animate-pulse" />
                <span className="text-xs font-bold">Google 已連接</span>
              </div>
            ) : (
              <button 
                onClick={handleGoogleConnect}
                className="flex items-center gap-2 px-3 py-1.5 bg-white border border-zinc-200 text-zinc-600 rounded-full hover:bg-zinc-50 transition-colors text-xs font-bold"
              >
                <div className="w-2 h-2 bg-zinc-300 rounded-full" />
                連接 Google 帳號
              </button>
            )}
          </div>
          
          <nav className="flex gap-1">
            <button 
              onClick={() => setActiveTab('input')}
              className={cn(
                "px-4 py-2 rounded-full text-sm font-medium transition-colors",
                activeTab === 'input' ? "bg-zinc-900 text-white" : "text-zinc-500 hover:bg-zinc-100"
              )}
            >
              輸入數據
            </button>
            <button 
              onClick={() => setActiveTab('results')}
              className={cn(
                "px-4 py-2 rounded-full text-sm font-medium transition-colors",
                activeTab === 'results' ? "bg-zinc-900 text-white" : "text-zinc-500 hover:bg-zinc-100"
              )}
            >
              計算結果
            </button>
            <button 
              onClick={() => setActiveTab('settings')}
              className={cn(
                "px-4 py-2 rounded-full text-sm font-medium transition-colors",
                activeTab === 'settings' ? "bg-zinc-900 text-white" : "text-zinc-500 hover:bg-zinc-100"
              )}
            >
              價格設定
            </button>
          </nav>
        </div>
      </header>

      <main className="flex-1 max-w-7xl mx-auto w-full p-4 md:p-8">
        <AnimatePresence mode="wait">
          {activeTab === 'input' && (
            <motion.div 
              key="input"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="space-y-6"
            >
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="text-xl font-semibold flex items-center gap-2">
                      <FileText className="w-5 h-5" />
                      貼上訂單文字
                    </h2>
                    <button 
                      onClick={() => setInputText('')}
                      className="text-xs text-zinc-400 hover:text-zinc-600 underline"
                    >
                      清空
                    </button>
                  </div>
                  <textarea 
                    value={inputText}
                    onChange={(e) => setInputText(e.target.value)}
                    placeholder="在此貼上您的訂單資訊..."
                    className="w-full h-[400px] p-4 rounded-2xl border border-zinc-200 bg-white focus:ring-2 focus:ring-zinc-900 focus:border-transparent outline-none transition-all resize-none font-mono text-sm leading-relaxed"
                  />
                </div>

                <div className="space-y-4">
                  <h2 className="text-xl font-semibold flex items-center gap-2">
                    <Upload className="w-5 h-5" />
                    或上傳檔案
                  </h2>
                  <div 
                    {...getRootProps()} 
                    className={cn(
                      "h-[400px] border-2 border-dashed rounded-2xl flex flex-col items-center justify-center p-8 transition-colors cursor-pointer",
                      isDragActive ? "border-zinc-900 bg-zinc-50" : "border-zinc-200 hover:border-zinc-400"
                    )}
                  >
                    <input {...getInputProps()} />
                    <div className="w-16 h-16 bg-zinc-100 rounded-full flex items-center justify-center mb-4">
                      <Upload className="w-8 h-8 text-zinc-400" />
                    </div>
                    <p className="text-zinc-600 font-medium">拖放檔案至此，或點擊上傳</p>
                    <p className="text-zinc-400 text-sm mt-2">支援 .txt, .csv 格式</p>
                  </div>
                </div>
              </div>

              <div className="flex justify-center pt-4">
                <button 
                  onClick={handleParse}
                  disabled={isParsing || !inputText.trim()}
                  className="bg-zinc-900 text-white px-8 py-4 rounded-2xl font-bold flex items-center gap-3 hover:bg-zinc-800 disabled:opacity-50 disabled:cursor-not-allowed transition-all shadow-lg shadow-zinc-200"
                >
                  {isParsing ? (
                    <>
                      <Loader2 className="w-5 h-5 animate-spin" />
                      {inputText.length > 2000 ? '正在分段處理大量訂單...' : '正在分析訂單...'}
                    </>
                  ) : (
                    <>
                      <Calculator className="w-5 h-5" />
                      開始自動計算
                    </>
                  )}
                </button>
              </div>
            </motion.div>
          )}

          {activeTab === 'results' && (
            <motion.div 
              key="results"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="space-y-8"
            >
              {orders.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-20 text-zinc-400 space-y-6">
                  <div className="flex flex-col items-center space-y-2">
                    <AlertCircle className="w-12 h-12 opacity-20" />
                    <p>尚未有解析結果，請先輸入數據。</p>
                  </div>
                  
                  <div className="flex gap-4">
                    <button 
                      onClick={() => setActiveTab('input')}
                      className="bg-zinc-900 text-white px-6 py-2 rounded-xl font-bold hover:bg-zinc-800 transition-all"
                    >
                      前往輸入數據
                    </button>
                    {!isGoogleAuth && (
                      <button 
                        onClick={handleGoogleConnect}
                        className="bg-white border border-zinc-200 text-zinc-900 px-6 py-2 rounded-xl font-bold hover:bg-zinc-50 transition-all"
                      >
                        先連接 Google 帳號
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div className="bg-white p-6 rounded-2xl border border-zinc-200 shadow-sm">
                      <p className="text-zinc-500 text-sm font-medium">訂單總數</p>
                      <p className="text-3xl font-bold mt-1">{orders.length}</p>
                    </div>
                    <div className="bg-white p-6 rounded-2xl border border-zinc-200 shadow-sm">
                      <p className="text-zinc-500 text-sm font-medium">預估總金額</p>
                      <p className="text-3xl font-bold mt-1 text-emerald-600">${totalRevenue.toLocaleString()}</p>
                    </div>
                    <div className="bg-white p-6 rounded-2xl border border-zinc-200 shadow-sm flex flex-col justify-between">
                      <p className="text-zinc-500 text-sm font-medium">雲端硬碟操作</p>
                      <div className="flex flex-col gap-2 mt-2">
                        <button 
                          onClick={handleExportToSheets}
                          disabled={isExporting}
                          className="w-full bg-blue-600 text-white px-4 py-2 rounded-xl text-sm font-bold flex items-center justify-center gap-2 hover:bg-blue-700 disabled:opacity-50 transition-colors"
                        >
                          {isExporting ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <Download className="w-4 h-4" />
                          )}
                          {isGoogleAuth ? '彙整至雲端總表' : '連接 Google 帳號'}
                        </button>
                        {isGoogleAuth && (
                          <div className="flex flex-col gap-1">
                            <a 
                              href={lastExportUrl || "https://drive.google.com"} 
                              target="_blank" 
                              rel="noreferrer"
                              className={`text-center text-xs font-medium underline ${lastExportUrl ? 'text-emerald-600 animate-pulse' : 'text-zinc-400 hover:text-zinc-600'}`}
                            >
                              {lastExportUrl ? '✨ 點此開啟剛匯出的總表' : '開啟我的雲端總表 (Google Drive)'}
                            </a>
                            {lastExportUrl && (
                              <p className="text-[10px] text-zinc-400 text-center">資料已成功追加至總表</p>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="space-y-4">
                    <h2 className="text-xl font-semibold">訂單詳情</h2>
                    <div className="grid grid-cols-1 gap-4">
                      {orders.map((order, idx) => (
                        <motion.div 
                          initial={{ opacity: 0, x: -10 }}
                          animate={{ opacity: 1, x: 0 }}
                          transition={{ delay: idx * 0.05 }}
                          key={order.id + idx}
                          className="bg-white border border-zinc-200 rounded-2xl overflow-hidden shadow-sm hover:shadow-md transition-shadow"
                        >
                          <div className="bg-zinc-50 px-6 py-4 border-b border-zinc-200 flex items-center justify-between">
                            <div className="flex items-center gap-4">
                              <span className="bg-zinc-900 text-white text-xs font-bold px-2 py-1 rounded">#{order.id}</span>
                              <span className="text-zinc-500 font-mono text-sm">{order.reference}</span>
                              {order.customerName && (
                                <span className="text-zinc-900 font-bold text-sm bg-zinc-200 px-2 py-1 rounded">
                                  客戶：{order.customerName}
                                </span>
                              )}
                            </div>
                            <div className="text-right">
                              <span className="text-sm text-zinc-400 mr-2">總計</span>
                              <span className="text-lg font-bold text-zinc-900">${order.totalAmount?.toLocaleString()}</span>
                            </div>
                          </div>
                          <div className="p-6">
                            <table className="w-full text-sm">
                              <thead>
                                <tr className="text-zinc-400 border-b border-zinc-100">
                                  <th className="text-left font-medium pb-3">品名</th>
                                  <th className="text-center font-medium pb-3">數量</th>
                                  <th className="text-right font-medium pb-3">單價</th>
                                  <th className="text-right font-medium pb-3">小計</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-zinc-50">
                                {order.items.map((item, i) => (
                                  <tr key={i} className="group">
                                    <td className="py-3 text-zinc-700">{item.name}</td>
                                    <td className="py-3 text-center font-mono">{item.quantity}</td>
                                    <td className="py-3 text-right text-zinc-400">
                                      {item.unitPrice ? `$${item.unitPrice}` : <span className="text-red-400">未設定</span>}
                                    </td>
                                    <td className="py-3 text-right font-semibold">
                                      {item.totalPrice ? `$${item.totalPrice.toLocaleString()}` : '-'}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                            <div className="mt-4 pt-4 border-t border-zinc-100">
                              <p className="text-[10px] text-zinc-300 uppercase tracking-widest font-bold mb-2">原始文字</p>
                              <p className="text-xs text-zinc-400 italic bg-zinc-50 p-3 rounded-lg leading-relaxed">
                                {order.rawText}
                              </p>
                            </div>
                          </div>
                        </motion.div>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </motion.div>
          )}

          {activeTab === 'settings' && (
            <motion.div 
              key="settings"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="space-y-6"
            >
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <h2 className="text-2xl font-bold">價格表管理</h2>
                  <p className="text-zinc-500">設定產品名稱與對應的單價，系統將自動匹配。</p>
                </div>
                <div className="flex gap-2">
                  <div className="relative">
                    <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400" />
                    <input 
                      type="text"
                      placeholder="搜尋產品..."
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      className="pl-9 pr-4 py-2 bg-white border border-zinc-200 rounded-xl text-sm focus:ring-2 focus:ring-zinc-900 outline-none"
                    />
                  </div>
                  <button 
                    onClick={fetchPricesFromGoogle}
                    disabled={isSyncing}
                    className="bg-white border border-zinc-200 text-zinc-700 px-4 py-2 rounded-xl text-sm font-bold flex items-center gap-2 hover:bg-zinc-50 disabled:opacity-50"
                  >
                    {isSyncing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                    從雲端同步
                  </button>
                  <button 
                    onClick={savePricesToGoogle}
                    disabled={isSyncing}
                    className="bg-white border border-zinc-200 text-zinc-700 px-4 py-2 rounded-xl text-sm font-bold flex items-center gap-2 hover:bg-zinc-50 disabled:opacity-50"
                  >
                    {isSyncing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                    儲存至雲端
                  </button>
                  <button 
                    onClick={addPriceRow}
                    className="bg-zinc-900 text-white px-4 py-2 rounded-xl text-sm font-bold flex items-center gap-2 hover:bg-zinc-800"
                  >
                    <Plus className="w-4 h-4" />
                    新增品項
                  </button>
                </div>
              </div>

              <div className="bg-white border border-zinc-200 rounded-2xl overflow-hidden shadow-sm">
                <table className="w-full">
                  <thead>
                    <tr className="bg-zinc-50 border-b border-zinc-200 text-zinc-500 text-xs uppercase tracking-wider">
                      <th className="text-left px-6 py-4 font-bold">產品關鍵字 (系統會進行模糊匹配)</th>
                      <th className="text-right px-6 py-4 font-bold w-40">單價 ($)</th>
                      <th className="text-center px-6 py-4 font-bold w-20">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {filteredPrices.map((price) => (
                      <tr key={price.id} className="hover:bg-zinc-50/50 transition-colors">
                        <td className="px-6 py-3">
                          <input 
                            type="text"
                            value={price.name}
                            onChange={(e) => updatePriceRow(price.id, 'name', e.target.value)}
                            placeholder="例如: SP2 彈"
                            className="w-full bg-transparent border-none focus:ring-0 font-medium text-zinc-800 p-0"
                          />
                        </td>
                        <td className="px-6 py-3">
                          <input 
                            type="number"
                            value={price.price}
                            onChange={(e) => updatePriceRow(price.id, 'price', parseInt(e.target.value) || 0)}
                            className="w-full bg-transparent border-none focus:ring-0 text-right font-mono font-bold text-zinc-900 p-0"
                          />
                        </td>
                        <td className="px-6 py-3 text-center">
                          <button 
                            onClick={() => deletePriceRow(price.id)}
                            className="text-zinc-300 hover:text-red-500 transition-colors"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ))}
                    {filteredPrices.length === 0 && (
                      <tr>
                        <td colSpan={3} className="px-6 py-12 text-center text-zinc-400">
                          找不到相關產品。
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      {/* Footer */}
      <footer className="bg-white border-t border-zinc-200 py-8">
        <div className="max-w-7xl mx-auto px-4 flex flex-col md:flex-row items-center justify-between gap-4">
          <p className="text-zinc-400 text-sm">© 2026 AI 訂單價格計算器. Powered by Gemini.</p>
          <div className="flex gap-6">
            <a href="#" className="text-zinc-400 hover:text-zinc-900 text-sm font-medium transition-colors">隱私政策</a>
            <a href="#" className="text-zinc-400 hover:text-zinc-900 text-sm font-medium transition-colors">使用條款</a>
            <a href="#" className="text-zinc-400 hover:text-zinc-900 text-sm font-medium transition-colors">聯繫我們</a>
          </div>
        </div>
      </footer>
    </div>
  );
}
