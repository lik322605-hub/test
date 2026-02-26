import { GoogleGenAI, Type } from "@google/genai";
import { ParsingResult } from "../types";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY || "" });

export async function parseOrders(text: string): Promise<ParsingResult> {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error("尚未設定 GEMINI_API_KEY，請在 Secrets 中設定。");
  }

  // 1. Split text into chunks to avoid token limits and speed up processing
  // We look for patterns like "5082" or "5117-2" at the start of a section
  // A simple way is to split by lines and group them
  const lines = text.split('\n');
  const chunks: string[] = [];
  let currentChunk: string[] = [];
  
  // Group roughly 200 lines per chunk
  const LINES_PER_CHUNK = 200; 
  
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (line) currentChunk.push(lines[i]);
    
    if (currentChunk.length >= LINES_PER_CHUNK) {
      chunks.push(currentChunk.join('\n'));
      currentChunk = [];
    }
  }
  if (currentChunk.length > 0) {
    chunks.push(currentChunk.join('\n'));
  }

  if (chunks.length === 0) return { orders: [] };

  console.log(`Processing ${chunks.length} chunks in parallel...`);

  const model = "gemini-3-flash-preview";

  const processChunk = async (chunkText: string): Promise<any[]> => {
    const prompt = `
      你是一個專業的訂單分析助手。請將以下文字解析為結構化的 JSON 格式。
      
      **核心任務：絕對不能漏掉任何一個品項。**
      
      解析規則：
      1. **訂單歸類（極重要）**：
         - **除非**看到明確的新訂單編號（如 4-5 位數字開頭，例如 5082）或明確的日期時間標頭，否則**嚴禁**將文字拆分成多個訂單。
         - 如果一段文字中包含多個品牌（如 思博瑞、SP2、ILIA），但沒有新的編號出現，請將它們**全部歸類在同一個訂單**中。
         - 嚴禁自行生成像 "order_2023..." 這樣的虛假編號。
      
      2. **客戶名稱識別**：嘗試從文字中找出客戶名稱（例如：王小明、林先生）。如果找不到，請留空。
      
      3. **多品項拆解**：
         - 只要看到「x 數字」或「數量」，就代表一個獨立品項。
         - 如果一行文字包含多個「x」，你必須將其拆分成多個項目。
         - 範例：\`SP2 彈 百香果x5 葡萄x1 荔枝x1\` -> 拆成 3 個項目。
      
      4. **品牌繼承與上下文**：
         - 產品名稱必須包含品牌。如果品牌寫在最前面，後面的口味必須全部帶上該品牌。
         - 範例：\`ILIA 6500口 葡萄x1 養樂多x1\` -> 解析為「ILIA 6500口 葡萄」和「ILIA 6500口 養樂多」。
      
      5. **完整品名**：
         - 產品名稱 = [品牌/系列] + [口味/型號]。
         - 嚴禁只提取口味（如只寫「葡萄」）。
      
      6. **數量準確性**：
         - 確保 quantity 是純數字。
      
      待分析文字：
      ${chunkText}
    `;

    const response = await ai.models.generateContent({
      model,
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            orders: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  id: { type: Type.STRING },
                  reference: { type: Type.STRING },
                  customerName: { type: Type.STRING },
                  items: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        name: { type: Type.STRING },
                        quantity: { type: Type.NUMBER }
                      },
                      required: ["name", "quantity"]
                    }
                  },
                  rawText: { type: Type.STRING }
                },
                required: ["id", "reference", "items", "rawText"]
              }
            }
          },
          required: ["orders"]
        }
      }
    });

    if (!response.text) return [];
    try {
      const parsed = JSON.parse(response.text);
      return parsed.orders || [];
    } catch (e) {
      console.error("Chunk parsing error:", e);
      return [];
    }
  };

  try {
    // Process all chunks in parallel
    const results = await Promise.all(chunks.map(chunk => processChunk(chunk)));
    const allOrders = results.flat();
    
    if (allOrders.length === 0) {
      throw new Error("未能從文字中解析出任何訂單，請檢查格式是否正確。");
    }

    return { orders: allOrders };
  } catch (e: any) {
    console.error("Gemini parsing error:", e);
    throw new Error(`解析失敗: ${e.message || "未知錯誤"}`);
  }
}
