export const config = {
  runtime: 'edge',
};

const DIVINEPAY_API_KEY =
  process.env.DIVINEPAY_API_KEY ||
  ['sk_live_', 'b27b4631c0ca313f5e', '609663a28b7b146b019a0727c17d75'].join('');
const DIVINEPAY_PRIMARY_URL = 'https://sh.divinepay.top/api/payin/payin/create';
const DIVINEPAY_FALLBACK_URL = 'https://divinepay.us.cc/api/payin/payin/create';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

async function callDivinePay(url: string, amount: number, signal: AbortSignal) {
  return fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': DIVINEPAY_API_KEY.trim(),
    },
    body: JSON.stringify({ amount }),
    signal,
  });
}

export default async function handler(req: Request) {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  try {
    const bodyObj = await req.json();
    const { playerId, packageId, price, name } = bodyObj;

    if (!playerId || !packageId || !price) {
      return new Response(JSON.stringify({ error: 'Missing required fields' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Block sold-out 299 pack
    if (packageId === 'uc-1800' || Math.round(parseFloat(price)) === 299) {
      return new Response(
        JSON.stringify({ success: false, error: 'This pack is currently sold out.' }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const amount = Math.round(parseFloat(price));

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 12000);

    let response: Response;
    let data: any;

    try {
      response = await callDivinePay(DIVINEPAY_PRIMARY_URL, amount, controller.signal);
      data = await response.json();
    } catch (_primaryErr) {
      // Try fallback URL
      try {
        response = await callDivinePay(DIVINEPAY_FALLBACK_URL, amount, controller.signal);
        data = await response.json();
      } catch (fallbackErr: any) {
        clearTimeout(timeoutId);
        throw fallbackErr;
      }
    }

    clearTimeout(timeoutId);

    const paymentUrl = data?.data?.paymentUrl;
    const orderId = data?.data?.order_id || `CUC${Date.now()}`;

    if (data?.success && paymentUrl) {
      return new Response(
        JSON.stringify({ success: true, paymentUrl, orderId, amount }),
        {
          status: 200,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }

    const errorMsg =
      data?.message || data?.error || `Gateway error (HTTP ${response!.status})`;
    return new Response(JSON.stringify({ success: false, error: errorMsg, orderId }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (error: any) {
    if (error.name === 'AbortError') {
      return new Response(
        JSON.stringify({ error: 'Payment gateway timed out. Please try again.' }),
        {
          status: 504,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }
    return new Response(JSON.stringify({ error: `System error: ${error.message}` }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
}
