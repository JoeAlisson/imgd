const express = require('express');
const axios = require('axios');
const cheerio = require('cheerio');
const cors = require('cors');
const path = require('path');

const app = express();
const PORT = 3000;

app.use(cors());
app.use(express.json());
app.use(express.static('public'));

// Função para extrair a melhor resolução do srcset
function getBestImageFromSrcset(srcset) {
  if (!srcset) return null;
  
  const images = srcset.split(',').map(img => img.trim());
  let bestImage = null;
  let bestWidth = 0;
  
  for (const img of images) {
    const parts = img.split(' ');
    const url = parts[0];
    const widthStr = parts[1] || '0w';
    const width = parseInt(widthStr);
    
    // Preferir 1024w, mas se não tiver, pegar a maior resolução disponível
    if (width >= bestWidth) {
      bestWidth = width;
      bestImage = url;
    }
  }
  
  return bestImage;
}

// Função para normalizar URLs (remove duplicatas por variações sutis)
function normalizeUrl(url, baseUrl) {
  if (!url) return null;
  
  let normalizedUrl = url;
  
  // Se já é uma URL completa
  if (url.startsWith('http://') || url.startsWith('https://')) {
    normalizedUrl = url;
  }
  // Se começa com //, adicionar https:
  else if (url.startsWith('//')) {
    normalizedUrl = 'https:' + url;
  }
  // Se é um caminho relativo, combinar com base URL
  else if (url.startsWith('/')) {
    const baseObject = new URL(baseUrl);
    normalizedUrl = baseObject.origin + url;
  }
  // Caminho relativo
  else {
    const baseObject = new URL(baseUrl);
    normalizedUrl = baseObject.origin + '/' + url;
  }
  
  try {
    // Parsear URL para normalizar (remove trailing slashes, normaliza protocolo)
    const urlObj = new URL(normalizedUrl);
    // Remover trailing slash e query params para comparação
    let cleanUrl = urlObj.origin + urlObj.pathname;
    
    // Remover trailing slash se houver
    cleanUrl = cleanUrl.replace(/\/$/, '');
    
    return cleanUrl;
  } catch (e) {
    // Se falhar em parsear, retornar como está
    return normalizedUrl.replace(/\/$/, '').toLowerCase();
  }
}

// Rota para parser de imagens
app.post('/api/parse-images', async (req, res) => {
  try {
    const { url } = req.body;
    
    if (!url) {
      return res.status(400).json({ error: 'URL é obrigatória' });
    }
    
    // Validar URL
    let normalizedUrl = url;
    if (!url.startsWith('http://') && !url.startsWith('https://')) {
      normalizedUrl = 'https://' + url;
    }
    
    // Fazer requisição da página
    const response = await axios.get(normalizedUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
      }
    });
    
    const html = response.data;
    const $ = cheerio.load(html);
    
    const images = [];
    const processedUrls = new Set();
    
    // 1. Procurar por imagens em tags <img> com srcset
    $('img[srcset]').each((index, element) => {
      const srcset = $(element).attr('srcset');
      const alt = $(element).attr('alt') || 'image-' + (index + 1);
      
      const imageUrl = getBestImageFromSrcset(srcset);
      if (imageUrl) {
        const normalizedImageUrl = normalizeUrl(imageUrl, normalizedUrl);
        if (!processedUrls.has(normalizedImageUrl)) {
          processedUrls.add(normalizedImageUrl);
          images.push({
            url: normalizedImageUrl,
            source: 'img-srcset',
            alt: alt,
            type: 'img'
          });
        }
      }
    });
    
    // 2. Procurar por divs com data-desktop-zoom (sempre, não só se não encontrou)
    let zoomIndex = 0;
    $('[data-desktop-zoom]').each((index, element) => {
      const imageUrl = $(element).attr('data-desktop-zoom');
      if (imageUrl) {
        const normalizedImageUrl = normalizeUrl(imageUrl, normalizedUrl);
        if (!processedUrls.has(normalizedImageUrl)) {
          processedUrls.add(normalizedImageUrl);
          zoomIndex++;
          images.push({
            url: normalizedImageUrl,
            source: 'data-desktop-zoom',
            alt: 'zoom-image-' + zoomIndex,
            type: 'div'
          });
        }
      }
    });
    
    // 3. Procurar por qualquer tag img (sempre, não só se não encontrou)
    let imgIndex = 0;
    $('img[src]').each((index, element) => {
      const src = $(element).attr('src');
      const alt = $(element).attr('alt') || 'image-' + (index + 1);
      
      if (src && !src.includes('data:')) {
        const normalizedImageUrl = normalizeUrl(src, normalizedUrl);
        if (!processedUrls.has(normalizedImageUrl)) {
          processedUrls.add(normalizedImageUrl);
          imgIndex++;
          images.push({
            url: normalizedImageUrl,
            source: 'img-src',
            alt: alt,
            type: 'img'
          });
        }
      }
    });
    
    // Usar o array images que já tem duplicatas removidas
    const uniqueImages = images;
    
    res.json({
      success: true,
      totalImages: uniqueImages.length,
      images: uniqueImages
    });
    
  } catch (error) {
    console.error('Erro ao fazer parser:', error.message);
    res.status(500).json({ 
      error: 'Erro ao fazer parser da página: ' + error.message 
    });
  }
});

// Rota para download de imagem
app.post('/api/download-image', async (req, res) => {
  try {
    const { imageUrl, filename } = req.body;
    
    if (!imageUrl) {
      return res.status(400).json({ error: 'URL da imagem é obrigatória' });
    }
    
    const response = await axios.get(imageUrl, {
      responseType: 'stream',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
      }
    });
    
    const contentType = response.headers['content-type'] || 'application/octet-stream';
    const name = filename || 'imagem-' + Date.now() + '.webp';
    
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
    
    response.data.pipe(res);
    
  } catch (error) {
    console.error('Erro ao fazer download:', error.message);
    res.status(500).json({ 
      error: 'Erro ao fazer download da imagem: ' + error.message 
    });
  }
});

app.listen(PORT, () => {
  console.log(`Servidor rodando em http://localhost:${PORT}`);
});
