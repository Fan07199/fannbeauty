// Vercel Serverless Function: POST /api/newebpay-return
// 客人在藍新刷完卡後，瀏覽器會被帶回這支（ReturnURL）。這裡只負責把客人導回官網；
// 真正標記「已付款」是 newebpay-notify 在背景做的。

const newebpay = require('./_newebpay');
const SITE_URL = process.env.SITE_URL || 'https://www.fann-beauty.com';

module.exports = async function handler(req, res) {
    let to = `${SITE_URL}/?go=orders`;
    try {
        const data = newebpay.configured() ? newebpay.parseResult(req.body || {}) : null;
        const tradeNo = data && data.Result ? newebpay.tradeNoOf(data.Result.MerchantOrderNo) : '';
        if (data && String(data.Status) === 'SUCCESS' && /^[A-Za-z0-9]{1,30}$/.test(tradeNo)) {
            to = `${SITE_URL}/?paidTrade=${encodeURIComponent(tradeNo)}`;
        }
    } catch (e) { console.error('newebpay-return error:', e); }
    res.statusCode = 302;
    res.setHeader('Location', to);
    res.end();
};
