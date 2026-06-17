const express = require('express');
const path = require('path');
const { GoogleGenerativeAI } = require('@google/generative-ai');

// 🔑 啟動保險箱機制：
// 在你的電腦上，它會讀取 .env 檔案。
// 在 Render 上，因為找不到 .env，它會安靜地略過，這完全不會報錯！
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3000; // 💡 小細節：Render 會自動分配 PORT，所以加上 process.env.PORT

// ================== 初始化真正的 AI ==================
// 程式會自動從 Render 的 Environment Variables 抓取這把金鑰
const API_KEY = process.env.GEMINI_API_KEY;
if (!API_KEY) {
    console.error("🚨 警告：找不到 GEMINI_API_KEY！");
}

const genAI = new GoogleGenerativeAI(API_KEY);
const model = genAI.getGenerativeModel({ model: "gemini-2.5-flash" });

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ================== 記憶體資料庫 ==================
let currentBalance = 0;
let transactionHistory = [];
let aiUsageCount = 0;
const AI_LIMIT_MAX = 5; 

// ================== 呼叫真實 AI 的核心方法 ==================
async function callRealAI(userText) {
    const prompt = `
    你現在是一個專業的財務記帳助手。請分析以下使用者的文字：
    1. 判斷這個行為是屬於「花錢」還是「儲蓄」。
    2. 找出這個行為涉及的具體金額（純數字）。
    
    請嚴格只回傳 JSON 格式，不要加任何其他對話或廢話。
    如果無法判斷，category 請填 "未分類"，amount 填 0。
    
    JSON 格式範例：
    {"category": "花錢", "amount": 150}
    {"category": "儲蓄", "amount": 3000}
    
    使用者文字：「${userText}」
    `;

    try {
        const result = await model.generateContent(prompt);
        const responseText = result.response.text();
        const cleanJsonString = responseText.replace(/```json/g, '').replace(/```/g, '').trim();
        const parsedData = JSON.parse(cleanJsonString);
        return parsedData;
    } catch (error) {
        console.error("❌ AI 分析失敗：", error);
        return { category: "未分類", amount: 0 };
    }
}

// ================== API 路由介面 ==================

app.get('/api/status', (req, res) => {
    res.json({
        balance: currentBalance,
        history: transactionHistory,
        aiUsage: aiUsageCount,
        aiMax: AI_LIMIT_MAX
    });
});

app.post('/api/action', async (req, res) => {
    const { behaviorText } = req.body;

    if (!behaviorText || behaviorText.trim() === "") {
        return res.status(400).json({ success: false, message: "請輸入有效的行為文字！" });
    }

    if (aiUsageCount >= AI_LIMIT_MAX) {
        return res.status(429).json({ 
            success: false, 
            message: "已達到今天使用上限" 
        });
    }

    aiUsageCount++; 

    const aiResult = await callRealAI(behaviorText);

    if (aiResult.category === "未分類" || aiResult.amount === 0) {
        return res.json({ 
            success: false, 
            message: `AI 看不懂這句話的財務意義（已消耗 1 次額度）。建議輸入如：'去好市多買肉花了2000'。`,
            aiUsage: aiUsageCount
        });
    }

    if (aiResult.category === "花錢") {
        currentBalance -= aiResult.amount;
    } else if (aiResult.category === "儲蓄") {
        currentBalance += aiResult.amount;
    }

    transactionHistory.push({
        id: Date.now(),
        text: behaviorText,
        category: aiResult.category,
        amount: aiResult.amount,
        timestamp: new Date().toLocaleTimeString()
    });

    res.json({
        success: true,
        message: `AI 成功分析！判定為【${aiResult.category}】，金額：$${aiResult.amount}`,
        balance: currentBalance,
        history: transactionHistory,
        aiUsage: aiUsageCount
    });
});

app.listen(PORT, () => {
    console.log(`🚀 真 AI 伺服器已啟動！Port: ${PORT}`);
});