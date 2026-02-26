import express from "express";
import { createServer as createViteServer } from "vite";
import { google } from "googleapis";
import session from "express-session";
import cookieParser from "cookie-parser";
import path from "path";

const app = express();
const PORT = 3000;

// Required for cookies to work in an iframe behind a proxy
app.set('trust proxy', 1);

// Middleware
app.use(express.json());
app.use(cookieParser());
app.use(session({
  secret: "ai-order-calculator-secret-v2",
  resave: true, // Changed to true to help with session persistence
  saveUninitialized: true,
  name: 'google-auth-session', // Specific name for the cookie
  cookie: { 
    secure: true, 
    sameSite: 'none',
    httpOnly: true,
    maxAge: 24 * 60 * 60 * 1000 // 1 day
  }
}));

const getOAuth2Client = () => new google.auth.OAuth2(
  process.env.GOOGLE_CLIENT_ID,
  process.env.GOOGLE_CLIENT_SECRET,
  `${process.env.APP_URL}/auth/callback`
);

// API Routes
app.get("/api/auth/url", (req, res) => {
  const { redirectUri } = req.query;
  const client = new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    (redirectUri as string)
  );
  
  const url = client.generateAuthUrl({
    access_type: "offline",
    scope: [
      "https://www.googleapis.com/auth/spreadsheets",
      "https://www.googleapis.com/auth/drive.file",
      "https://www.googleapis.com/auth/userinfo.email"
    ],
    prompt: "consent",
    state: redirectUri as string
  });
  res.json({ url });
});

app.get("/auth/callback", async (req, res) => {
  const { code, state } = req.query;
  const redirectUri = state as string;
  
  const client = new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    redirectUri
  );

  try {
    const { tokens } = await client.getToken(code as string);
    const tokensJson = JSON.stringify(tokens);
    
    res.send(`
      <html>
        <head>
          <title>授權成功</title>
          <meta charset="utf-8">
        </head>
        <body style="font-family: sans-serif; text-align: center; padding-top: 50px; background: #f9fafb;">
          <div style="max-width: 400px; margin: 0 auto; padding: 30px; background: white; border-radius: 16px; box-shadow: 0 4px 6px -1px rgb(0 0 0 / 0.1);">
            <div style="font-size: 48px; margin-bottom: 20px;">✅</div>
            <h2 style="color: #059669; margin-bottom: 10px;">授權成功！</h2>
            <p style="color: #4b5563; margin-bottom: 25px;">正在將您的資料傳回主程式，請稍候...</p>
            <button id="closeBtn" style="background: #10b981; color: white; border: none; padding: 12px 24px; border-radius: 10px; cursor: pointer; font-weight: bold; width: 100%;">
              點此手動關閉視窗
            </button>
          </div>
          <script>
            const tokens = ${tokensJson};
            function sendAndClose() {
              if (window.opener) {
                window.opener.postMessage({ 
                  type: 'OAUTH_AUTH_SUCCESS', 
                  tokens: tokens 
                }, '*');
                setTimeout(() => window.close(), 500);
              }
            }
            document.getElementById('closeBtn').onclick = sendAndClose;
            sendAndClose();
          </script>
        </body>
      </html>
    `);
  } catch (error) {
    console.error("Error getting tokens", error);
    res.status(500).send("Authentication failed: " + (error as any).message);
  }
});

// Helper to get tokens from header or session
const getTokens = (req: express.Request) => {
  const headerTokens = req.headers['x-google-tokens'] || req.headers['x-goog-tokens'];
  if (headerTokens) {
    try {
      return JSON.parse(headerTokens as string);
    } catch (e) {
      console.error("Token parse error:", e);
      return null;
    }
  }
  return (req.session as any).tokens;
};

app.get("/api/auth/status", (req, res) => {
  const tokens = getTokens(req);
  res.json({ isAuthenticated: !!tokens });
});

app.post("/api/export-to-sheets", async (req, res) => {
  const tokens = getTokens(req);
  if (!tokens) {
    return res.status(401).json({ error: "Not authenticated" });
  }

  const { orders, customerName } = req.body;
  const client = getOAuth2Client();
  client.setCredentials(tokens);

  const drive = google.drive({ version: "v3", auth: client });
  const sheets = google.sheets({ version: "v4", auth: client });

  const masterListName = customerName ? `${customerName} 訂單總表` : "AI_Order_Master_List";

  try {
    // 1. Get or Create Master Spreadsheet
    const searchResponse = await drive.files.list({
      q: `name = '${masterListName}' and mimeType = 'application/vnd.google-apps.spreadsheet' and trashed = false`,
      fields: "files(id, name, webViewLink)",
    });

    let spreadsheetId;
    if (searchResponse.data.files && searchResponse.data.files.length > 0) {
      spreadsheetId = searchResponse.data.files[0].id;
    } else {
      const spreadsheet = await sheets.spreadsheets.create({
        requestBody: { properties: { title: masterListName } }
      });
      spreadsheetId = spreadsheet.data.spreadsheetId;
    }

    // 2. Setup "總表" (Summary Sheet) if it doesn't exist
    const spreadsheetMetadata = await sheets.spreadsheets.get({ spreadsheetId: spreadsheetId! });
    const existingSheets = spreadsheetMetadata.data.sheets || [];
    const summarySheetName = "總表";
    const hasSummary = existingSheets.some(s => s.properties?.title === summarySheetName);

    if (!hasSummary) {
      await sheets.spreadsheets.batchUpdate({
        spreadsheetId: spreadsheetId!,
        requestBody: {
          requests: [{
            addSheet: { properties: { title: summarySheetName, index: 0 } }
          }]
        }
      });
      // Add Headers to Summary
      await sheets.spreadsheets.values.update({
        spreadsheetId: spreadsheetId!,
        range: `${summarySheetName}!A1`,
        valueInputOption: "RAW",
        requestBody: {
          values: [["日期", "每日總金額", "回帳金額", "上期金額(週)", "備註"]]
        }
      });
    }

    // 3. Setup Daily Sheet (e.g., 2024-02-26)
    const now = new Date();
    const taiwanDate = new Intl.DateTimeFormat('zh-TW', {
      year: 'numeric', month: '2-digit', day: '2-digit',
      timeZone: 'Asia/Taipei'
    }).format(now).replace(/\//g, '-');
    
    const dailySheetName = taiwanDate;
    const hasDailySheet = existingSheets.some(s => s.properties?.title === dailySheetName);

    if (!hasDailySheet) {
      await sheets.spreadsheets.batchUpdate({
        spreadsheetId: spreadsheetId!,
        requestBody: {
          requests: [{
            addSheet: { properties: { title: dailySheetName } }
          }]
        }
      });
      // Add Headers to Daily Sheet
      await sheets.spreadsheets.values.update({
        spreadsheetId: spreadsheetId!,
        range: `${dailySheetName}!A1`,
        valueInputOption: "RAW",
        requestBody: {
          values: [["日期", "客戶名稱", "訂單編號", "物流單號", "商品", "數量", "單價", "小計", "總金額"]]
        }
      });
    }

    // 4. Prepare Daily Data Rows
    const dailyValues: any[][] = [];
    let batchTotal = 0;
    
    orders.forEach((order: any) => {
      batchTotal += (order.totalAmount || 0);
      order.items.forEach((item: any, index: number) => {
        dailyValues.push([
          index === 0 ? taiwanDate : "",
          index === 0 ? (order.customerName || "") : "",
          index === 0 ? order.id : "",
          index === 0 ? order.reference : "",
          item.name,
          item.quantity,
          item.unitPrice || 0,
          item.totalPrice || 0,
          index === 0 ? order.totalAmount || 0 : ""
        ]);
      });
    });

    // 5. Append to Daily Sheet
    await sheets.spreadsheets.values.append({
      spreadsheetId: spreadsheetId!,
      range: `${dailySheetName}!A1`,
      valueInputOption: "USER_ENTERED",
      requestBody: { values: dailyValues }
    });

    // 6. Update Summary Sheet
    // Check if today's entry already exists in Summary to avoid duplicates or to update
    const summaryData = await sheets.spreadsheets.values.get({
      spreadsheetId: spreadsheetId!,
      range: `${summarySheetName}!A:B`
    });
    const summaryRows = summaryData.data.values || [];
    const todayRowIndex = summaryRows.findIndex(row => row[0] === taiwanDate);

    if (todayRowIndex !== -1) {
      // Update existing row (Add to current total)
      const currentTotal = parseFloat(summaryRows[todayRowIndex][1]) || 0;
      await sheets.spreadsheets.values.update({
        spreadsheetId: spreadsheetId!,
        range: `${summarySheetName}!B${todayRowIndex + 1}`,
        valueInputOption: "USER_ENTERED",
        requestBody: { values: [[currentTotal + batchTotal]] }
      });
    } else {
      // Append new row to Summary
      await sheets.spreadsheets.values.append({
        spreadsheetId: spreadsheetId!,
        range: `${summarySheetName}!A1`,
        valueInputOption: "USER_ENTERED",
        requestBody: { 
          values: [[taiwanDate, batchTotal, 0, 0, ""]] 
        }
      });
    }

    const fileInfo = await drive.files.get({
      fileId: spreadsheetId!,
      fields: "webViewLink"
    });

    res.json({ url: fileInfo.data.webViewLink });
  } catch (error: any) {
    console.error("Detailed Export Error:", error);
    res.status(500).json({ error: "Export failed", details: error.message });
  }
});

app.get("/api/price-list", async (req, res) => {
  const tokens = getTokens(req);
  if (!tokens) return res.status(401).json({ error: "Not authenticated" });

  const { customerName } = req.query;
  const client = getOAuth2Client();
  client.setCredentials(tokens);
  const drive = google.drive({ version: "v3", auth: client });
  const sheets = google.sheets({ version: "v4", auth: client });

  const priceListName = customerName ? `${customerName} 價格表管理` : "AI_Order_Price_List";

  try {
    // Search for the price list file
    const response = await drive.files.list({
      q: `name = '${priceListName}' and mimeType = 'application/vnd.google-apps.spreadsheet' and trashed = false`,
      fields: "files(id, name)",
      spaces: "drive",
    });

    const files = response.data.files;
    if (!files || files.length === 0) {
      return res.json({ prices: [], spreadsheetId: null });
    }

    const spreadsheetId = files[0].id;
    
    // Get the actual sheet name
    const spreadsheetMetadata = await sheets.spreadsheets.get({
      spreadsheetId: spreadsheetId!,
    });
    const sheetName = spreadsheetMetadata.data.sheets?.[0].properties?.title || "Sheet1";

    const sheetData = await sheets.spreadsheets.values.get({
      spreadsheetId: spreadsheetId!,
      range: `${sheetName}!A2:B`, // Assume A is name, B is price
    });

    const rows = sheetData.data.values;
    const prices = (rows || []).map((row, index) => ({
      id: `google-${index}`,
      name: row[0] || "",
      price: parseInt(row[1]) || 0,
    }));

    res.json({ prices, spreadsheetId });
  } catch (error) {
    console.error("Error fetching price list", error);
    res.status(500).json({ error: "Failed to fetch price list" });
  }
});

app.post("/api/price-list", async (req, res) => {
  const tokens = getTokens(req);
  if (!tokens) return res.status(401).json({ error: "Not authenticated" });

  const { prices, customerName } = req.body;
  const client = getOAuth2Client();
  client.setCredentials(tokens);
  const drive = google.drive({ version: "v3", auth: client });
  const sheets = google.sheets({ version: "v4", auth: client });

  const priceListName = customerName ? `${customerName} 價格表管理` : "AI_Order_Price_List";

  try {
    // Search for existing file
    let response = await drive.files.list({
      q: `name = '${priceListName}' and mimeType = 'application/vnd.google-apps.spreadsheet' and trashed = false`,
      fields: "files(id, name)",
    });

    let spreadsheetId;
    if (response.data.files && response.data.files.length > 0) {
      spreadsheetId = response.data.files[0].id;
    } else {
      // Create new
      const spreadsheet = await sheets.spreadsheets.create({
        requestBody: {
          properties: { title: priceListName }
        }
      });
      spreadsheetId = spreadsheet.data.spreadsheetId;
    }

    // Get the actual sheet name
    const spreadsheetMetadata = await sheets.spreadsheets.get({
      spreadsheetId: spreadsheetId!,
    });
    const sheetName = spreadsheetMetadata.data.sheets?.[0].properties?.title || "Sheet1";

    // Prepare values
    const values = [["產品名稱", "單價"], ...prices.map((p: any) => [p.name, p.price])];

    await sheets.spreadsheets.values.update({
      spreadsheetId: spreadsheetId!,
      range: `${sheetName}!A1`,
      valueInputOption: "USER_ENTERED",
      requestBody: { values }
    });

    res.json({ success: true, spreadsheetId });
  } catch (error) {
    console.error("Error saving price list", error);
    res.status(500).json({ error: "Failed to save price list" });
  }
});

// Vite middleware for development
async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.join(__dirname, "dist")));
    app.get("*", (req, res) => {
      res.sendFile(path.join(__dirname, "dist", "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
