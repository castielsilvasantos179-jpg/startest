/**
 * api/create-pix.js
 * Função Serverless para Vercel - Cria transação PIX na AnubisPay
 * Versão simplificada para máxima compatibilidade
 */

module.exports = async (req, res) => {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método não permitido' });
  }

  try {
    const body = req.body || {};
    console.log('[create-pix] Payload recebido:', JSON.stringify(body, null, 2));

    const publicKey = process.env.ANUBISPAY_PUBLIC_KEY;
    const secretKey = process.env.ANUBISPAY_SECRET_KEY;

    if (!publicKey || !secretKey) {
      console.error('[create-pix] Chaves não configuradas');
      return res.status(500).json({
        error: 'Chaves AnubisPay não configuradas no Vercel'
      });
    }

    // Autenticação Basic
    const auth = 'Basic ' + Buffer.from(`${publicKey}:${secretKey}`).toString('base64');

    // Normalizar dados do cliente
    const cpfDigits = String(body.customer?.document || '').replace(/\D/g, '');
    let phoneDigits = String(body.customer?.phone || '').replace(/\D/g, '');
    
    // Se começar com 55, remove código do país
    if (phoneDigits.startsWith('55') && phoneDigits.length === 13) {
      phoneDigits = phoneDigits.substring(2);
    }

    // Garantir que telefone tenha 11 dígitos
    if (phoneDigits.length < 11) {
      phoneDigits = '11' + phoneDigits.substring(2); // fallback para DDD 11
    }

    // Normalizar endereço
    const zipCode = String(body.shipping?.zip_code || '').replace(/\D/g, '');

    // Calcular total a partir dos itens
    let totalAmount = 0;
    const items = [];
    
    if (Array.isArray(body.items) && body.items.length > 0) {
      body.items.forEach(item => {
        const qty = Math.max(1, parseInt(item.quantity) || 1);
        const unitPrice = Math.max(1, Math.round(parseFloat(item.unit_price || item.unitPrice) || 0));
        totalAmount += qty * unitPrice;
        
        items.push({
          title: String(item.name || item.title || 'Produto').substring(0, 100),
          quantity: qty,
          unitPrice: unitPrice,
          tangible: true
        });
      });
    } else if (body.amount) {
      // Fallback: usar amount como total
      totalAmount = Math.max(1, Math.round(parseFloat(body.amount)));
      items.push({
        title: 'Produto',
        quantity: 1,
        unitPrice: totalAmount,
        tangible: true
      });
    }

    if (totalAmount < 1) {
      return res.status(400).json({ error: 'Valor total inválido' });
    }

    // Montar payload simplificado
    const payload = {
      amount: totalAmount,
      paymentMethod: 'pix',
      customer: {
        name: String(body.customer?.name || 'Cliente').trim().substring(0, 100),
        email: String(body.customer?.email || 'nao@informado.com').trim().substring(0, 100),
        phone: phoneDigits,
        document: {
          number: cpfDigits,
          type: cpfDigits.length > 11 ? 'cnpj' : 'cpf'
        }
      },
      items: items,
      shipping: {
        fee: 0,
        address: {
          street: String(body.shipping?.street || 'Rua').substring(0, 100),
          streetNumber: String(body.shipping?.street_number || 'S/N').substring(0, 20),
          complement: String(body.shipping?.complement || '').substring(0, 100),
          neighborhood: String(body.shipping?.neighborhood || 'Bairro').substring(0, 100),
          city: String(body.shipping?.city || 'Cidade').substring(0, 100),
          state: String(body.shipping?.state || 'SP').toUpperCase().substring(0, 2),
          zipCode: zipCode,
          country: 'BR'
        }
      },
      pix: {
        expiresInDays: 1
      }
    };

    console.log('[create-pix] Enviando payload:', JSON.stringify(payload, null, 2));

    // Fazer requisição para AnubisPay
    const response = await fetch('https://api.anubispay.com.br/v1/transactions', {
      method: 'POST',
      headers: {
        'Authorization': auth,
        'Content-Type': 'application/json',
        'Accept': 'application/json'
      },
      body: JSON.stringify(payload)
    });

    const responseText = await response.text();
    console.log('[create-pix] Status:', response.status);
    console.log('[create-pix] Resposta:', responseText);

    let responseData;
    try {
      responseData = JSON.parse(responseText);
    } catch (e) {
      console.error('[create-pix] Erro ao parsear JSON:', e.message);
      return res.status(500).json({
        error: 'Erro ao processar resposta da AnubisPay',
        details: responseText
      });
    }

    // Se não foi sucesso, retornar erro
    if (!response.ok) {
      console.error('[create-pix] Erro da API:', responseData);
      return res.status(response.status).json({
        error: responseData.message || responseData.error || 'Erro na API de pagamento',
        details: responseData.errors || responseData
      });
    }

    // Sucesso! Normalizar resposta
    const pixObj = responseData.pix || {};
    const qrCode = pixObj.qrcode || pixObj.qr_code || '';

    return res.status(200).json({
      id: responseData.id,
      transactionId: responseData.id,
      status: responseData.status,
      amount: responseData.amount,
      pix: {
        qrcode: qrCode,
        qr_code: qrCode,
        expirationDate: pixObj.expirationDate,
        end2EndId: pixObj.end2EndId
      },
      pixCode: qrCode,
      pixQrCodeUrl: qrCode ? `https://api.qrserver.com/v1/create-qr-code/?size=250x250&data=${encodeURIComponent(qrCode)}` : ''
    });

  } catch (err) {
    console.error('[create-pix] Erro crítico:', err);
    return res.status(500).json({
      error: 'Erro interno ao processar pagamento',
      details: err.message
    });
  }
};
