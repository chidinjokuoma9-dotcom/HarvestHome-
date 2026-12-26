async function getPublicConfig(env, requestUrl) {
  try {
    const response = await env.ASSETS.fetch(new Request(new URL("/Config.js", requestUrl).toString()));
    if (!response.ok) return null;
    const source = await response.text();
    const supabaseUrl = source.match(/SUPABASE_URL\s*:\s*["']([^"']+)["']/)?.[1];
    const anonKey = source.match(/SUPABASE_ANON_KEY\s*:\s*["']([^"']+)["']/)?.[1];
    const publicUrl = source.match(/PUBLIC_APP_URL\s*:\s*["']([^"']+)["']/)?.[1];
    if (!supabaseUrl || !anonKey) return null;
    return { supabaseUrl: supabaseUrl.replace(/\/$/, ""), anonKey, publicUrl: publicUrl || requestUrl.origin };
  } catch {
    return null;
  }
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function replaceMeta(html, attribute, key, value) {
  const pattern = new RegExp("<meta\\s+" + attribute + "=[\\\"']" + key + "[\\\"']\\s+content=[\\\"'][^\\\"']*[\\\"']\\s*/?>", "i");
  const tag = '<meta ' + attribute + '="' + escapeHtml(key) + '" content="' + escapeHtml(value) + '">';
  if (pattern.test(html)) return html.replace(pattern, tag);
  return html.replace(/<\/head>/i, "  " + tag + "\n</head>");
}

function replaceTitle(html, title) {
  const safeTitle = escapeHtml(title);
  if (/<title>[\s\S]*?<\/title>/i.test(html)) {
    return html.replace(/<title>[\s\S]*?<\/title>/i, "<title>" + safeTitle + "</title>");
  }
  return html.replace(/<\/head>/i, "  <title>" + safeTitle + "</title>\n</head>");
}



async function loadPublishedPartnerStorefront(config, slug) {
  if (!slug || slug.length > 180 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return null;
  const params = new URLSearchParams({
    slug: "eq." + slug,
    is_published: "eq.true",
    removed_at: "is.null",
    select: "slug,seller_id,business_name,tagline,description,country,website,phone,logo_url,cover_url,updated_at",
    limit: "1"
  });
  const response = await fetch(config.supabaseUrl + "/rest/v1/partner_storefronts?" + params.toString(), {
    headers: { apikey: config.anonKey, Authorization: "Bearer " + config.anonKey, Accept: "application/json" }
  });
  if (!response.ok) return null;
  const rows = await response.json();
  return Array.isArray(rows) ? (rows[0] || null) : null;
}

async function loadPublishedPartnerListings(config, sellerId) {
  if (!sellerId) return [];
  const params = new URLSearchParams({
    seller_id: "eq." + sellerId,
    status: "eq.approved",
    select: "id,title,description,category,mode,price,currency,location,country,cover_url,created_at",
    order: "created_at.desc",
    limit: "12"
  });
  const response = await fetch(config.supabaseUrl + "/rest/v1/listings?" + params.toString(), {
    headers: { apikey: config.anonKey, Authorization: "Bearer " + config.anonKey, Accept: "application/json" }
  });
  if (!response.ok) return [];
  const rows = await response.json();
  return Array.isArray(rows) ? rows : [];
}

async function withPartnerStorefrontSeo(env, requestUrl, html, slug, userAgent = "") {
  const config = await getPublicConfig(env, requestUrl);
  if (!config) return html;
  let partner;
  try { partner = await loadPublishedPartnerStorefront(config, slug); } catch { return html; }
  if (!partner) return html;

  const name = String(partner.business_name || "HarvestHome Partner").trim().slice(0, 160);
  const tagline = String(partner.tagline || "").trim().slice(0, 180);
  const about = String(partner.description || tagline || ("Explore " + name + ", a business with a public storefront on HarvestHome.")).trim().slice(0, 4000);
  const country = String(partner.country || "").trim().slice(0, 100);
  const description = (tagline ? tagline + " — " : "") + about.replace(/\s+/g, " ");
  const metaDescription = description.slice(0, 300);
  const website = safeNewsUrl(partner.website);
  const logo = safeNewsUrl(partner.logo_url);
  const cover = safeNewsUrl(partner.cover_url);
  const image = cover || logo || "https://harvesthome.ng/favicon.svg";
  const canonicalUrl = new URL("/partner-storefront.html", config.publicUrl);
  canonicalUrl.searchParams.set("slug", String(partner.slug || slug));
  const canonical = canonicalUrl.toString();
  const title = name + " | HarvestHome Partner";

  html = replaceTitle(html, title);
  html = replaceMeta(html, "name", "description", metaDescription);
  html = replaceMeta(html, "name", "robots", "index,follow");
  html = replaceMeta(html, "property", "og:title", title);
  html = replaceMeta(html, "property", "og:description", metaDescription);
  html = replaceMeta(html, "property", "og:url", canonical);
  html = replaceMeta(html, "property", "og:type", "profile");
  html = replaceMeta(html, "property", "og:site_name", "HarvestHome");
  html = replaceMeta(html, "property", "og:image", image);
  html = replaceMeta(html, "property", "og:image:secure_url", image);
  html = replaceMeta(html, "property", "og:image:alt", name + " — HarvestHome partner");
  html = replaceMeta(html, "name", "twitter:card", "summary_large_image");
  html = replaceMeta(html, "name", "twitter:title", title);
  html = replaceMeta(html, "name", "twitter:description", metaDescription);
  html = replaceMeta(html, "name", "twitter:image", image);
  let partnerListings = [];
  try { partnerListings = await loadPublishedPartnerListings(config, partner.seller_id); } catch {}
  const listingCards = partnerListings.map((listing) => {
    const listingName = String(listing.title || "Marketplace listing").trim().slice(0, 180);
    const listingDescription = String(listing.description || "").trim().replace(/\s+/g, " ").slice(0, 260);
    const category = String(listing.category || "Marketplace").trim().slice(0, 80);
    const location = [listing.location, listing.country || country].filter(Boolean).map(x => String(x).trim()).join(", ");
    const coverUrl = safeNewsUrl(listing.cover_url);
    const listingUrl = new URL("/", config.publicUrl);
    listingUrl.searchParams.set("shared", "listing");
    listingUrl.searchParams.set("listing", String(listing.id));
    return '<article class="panel" style="margin-top:12px;display:flex;gap:14px;align-items:flex-start">' +
      (coverUrl ? '<img src="' + escapeHtml(coverUrl) + '" alt="' + escapeHtml(listingName) + '" loading="lazy" style="width:104px;height:88px;object-fit:cover;border-radius:10px">' : '') +
      '<div><h3 style="margin:0 0 5px">' + escapeHtml(listingName) + '</h3>' +
      '<p class="muted" style="margin:0 0 5px">' + escapeHtml(category) + (location ? ' · ' + escapeHtml(location) : '') + '</p>' +
      (listingDescription ? '<p style="margin:0 0 7px">' + escapeHtml(listingDescription) + '</p>' : '') +
      '<a href="' + escapeHtml(listingUrl.toString()) + '">View marketplace listing</a></div></article>';
  }).join("");
  const fallback = '<section class="panel" style="margin-top:18px"><span class="badge">Official HarvestHome Partner</span>' +
    '<h1>' + escapeHtml(name) + '</h1>' +
    (tagline ? '<p>' + escapeHtml(tagline) + '</p>' : '') +
    '<h2>About this business</h2><p>' + escapeHtml(about) + '</p>' +
    (country ? '<p>Business location: ' + escapeHtml(country) + '</p>' : '') +
    (partner.phone ? '<p>Business contact: ' + escapeHtml(String(partner.phone).slice(0, 40)) + '</p>' : '') +
    (website ? '<p><a href="' + escapeHtml(website) + '" rel="nofollow noopener">Visit business website</a></p>' : '') +
    '<h2>Current marketplace listings (' + partnerListings.length + ')</h2>' +
    (listingCards || '<p>There are no active approved listings at the moment.</p>') +
    '<p><a href="/partners">Browse the HarvestHome Partner Network</a></p></section>';
  // Keep the fully styled client-rendered storefront for real visitors.
  // Search and social crawlers still receive the server-rendered business content.
  const renderFallback = /googlebot|bingbot|duckduckbot|yandexbot|baiduspider|facebookexternalhit|twitterbot|linkedinbot|slackbot|whatsapp|telegrambot/i.test(String(userAgent));
  if (renderFallback) {
    html = html.replace(/<div id=["']page["']><div class=["']empty["'][^>]*>Loading partner storefront…<\/div><\/div>/i,
      '<div id="page">' + fallback + '</div>');
  }

  const structuredData = {
    "@context": "https://schema.org",
    "@type": "Organization",
    "name": name,
    "url": canonical,
    "description": metaDescription,
    "memberOf": { "@type": "Organization", "name": "HarvestHome Partner Network", "url": new URL("/partners", config.publicUrl).toString() },
    ...(country ? { "areaServed": country } : {}),
    ...(logo ? { "logo": logo } : {}),
    ...(image ? { "image": image } : {}),
    ...(website ? { "sameAs": [website] } : {}),
    ...(partner.phone ? { "telephone": String(partner.phone).slice(0, 40) } : {})
  };
  const jsonLd = JSON.stringify(structuredData).replace(/</g, "\\u003c");

  // A published storefront must have exactly one positive robots directive and
  // one canonical URL in the initial HTML response. Remove stale tags first so
  // a duplicate noindex or old canonical cannot override the published page.
  html = html.replace(/<meta\b(?=[^>]*\bname\s*=\s*["']robots["'])[^>]*>/gi, "");
  html = html.replace(/<link\b(?=[^>]*\brel\s*=\s*["']canonical["'])[^>]*>/gi, "");
  const seoHead = '<meta name="robots" content="index,follow">\n' +
    '<link rel="canonical" href="' + escapeHtml(canonical) + '">\n' +
    '<script type="application/ld+json">' + jsonLd + '</script>\n';
  html = html.replace(/<\/head>/i, seoHead + '</head>');
  return html;
}

async function loadPublishedNewsStory(config, slug) {
  const params = new URLSearchParams({
    slug: "eq." + slug,
    status: "eq.published",
    select: "title,slug,category,author_name,excerpt,content,featured_image_url,source_name,source_url,published_at,updated_at,status",
    limit: "1"
  });
  const response = await fetch(config.supabaseUrl + "/rest/v1/news_articles?" + params.toString(), {
    headers: {
      apikey: config.anonKey,
      Authorization: "Bearer " + config.anonKey,
      Accept: "application/json"
    }
  });
  if (!response.ok) return null;
  const rows = await response.json();
  const story = Array.isArray(rows) ? rows[0] : null;
  if (!story || String(story.status || "published") !== "published") return null;
  return story;
}

function safeNewsUrl(value) {
  try {
    const parsed = new URL(String(value || "").trim());
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.href : "";
  } catch {
    return "";
  }
}

function renderNewsStoryHtml(story, canonical) {
  const title = String(story.title || "HarvestHome News Story").trim();
  const author = String(story.author_name || "HarvestHome Editorial Team").trim();
  const excerpt = String(story.excerpt || "").trim();
  const content = String(story.content || "");
  const category = String(story.category || "News").trim();
  const image = safeNewsUrl(story.featured_image_url);
  const sourceUrl = safeNewsUrl(story.source_url);
  const publishedDate = story.published_at && !Number.isNaN(Date.parse(story.published_at))
    ? new Date(story.published_at)
    : null;
  const updatedDate = story.updated_at && !Number.isNaN(Date.parse(story.updated_at))
    ? new Date(story.updated_at)
    : null;
  const publishedAt = publishedDate ? publishedDate.toISOString() : "";
  // Never expose a modification date earlier than the original publication date.
  const modifiedAt = updatedDate && (!publishedDate || updatedDate > publishedDate)
    ? updatedDate.toISOString()
    : publishedAt;
  const teamByline = !author || /^(harvesthome editorial team|harvesthome news(?: &| and) insights)$/i.test(author);
  const authorStructuredData = {
    "@type": teamByline ? "Organization" : "Person",
    "name": author || "HarvestHome Editorial Team",
    ...(teamByline ? { "url": "https://harvesthome.ng/news-insights" } : {})
  };
  const paragraphs = content.split(/\n\s*\n/).map(part => part.trim()).filter(Boolean)
    .map(part => "<p>" + escapeHtml(part).replace(/\n/g, "<br>") + "</p>").join("\n");
  const readingMinutes = Math.max(1, Math.ceil(content.trim().split(/\s+/).filter(Boolean).length / 200));
  const sourceBlock = story.source_name
    ? '<div class="source"><strong>Publisher:</strong> HarvestHome News &amp; Insights<br><strong>Original source / reporting basis:</strong> ' + escapeHtml(story.source_name) +
      (sourceUrl ? ' · <a href="' + escapeHtml(sourceUrl) + '" target="_blank" rel="noopener noreferrer">View source ↗</a>' : "") + "</div>"
    : (sourceUrl ? '<div class="source"><a href="' + escapeHtml(sourceUrl) + '" target="_blank" rel="noopener noreferrer">View original source ↗</a></div>' : "");
  const articleHtml = '<span class="tag">' + escapeHtml(category) + "</span>" +
    "<h1>" + escapeHtml(title) + "</h1>" +
    '<p class="meta">By ' + escapeHtml(author) +
    (publishedAt ? " · Published " + escapeHtml(new Date(publishedAt).toLocaleDateString("en", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" })) : "") +
    (modifiedAt && modifiedAt !== publishedAt ? " · Updated " + escapeHtml(new Date(modifiedAt).toLocaleDateString("en", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" })) : "") +
    " · " + readingMinutes + " min read</p>" +
    (excerpt ? '<p class="summary">' + escapeHtml(excerpt) + "</p>" : "") +
    '<div class="story-actions"><a href="/news-insights.html">← More stories</a></div>' +
    (image ? '<img class="cover" src="' + escapeHtml(image) + '" alt="' + escapeHtml(title) + '" fetchpriority="high">' : "") +
    '<div class="body-copy">' + paragraphs + "</div>" + sourceBlock;

  const structuredData = {
    "@context": "https://schema.org",
    "@type": "NewsArticle",
    "headline": title.slice(0, 110),
    "description": excerpt.slice(0, 300),
    "author": authorStructuredData,
    "publisher": { "@type": "Organization", "name": "HarvestHome", "url": "https://harvesthome.ng/" },
    "mainEntityOfPage": { "@type": "WebPage", "@id": canonical },
    ...(publishedAt ? { "datePublished": publishedAt } : {}),
    ...(modifiedAt ? { "dateModified": modifiedAt } : {}),
    "inLanguage": "en-NG",
    ...(image ? { "image": [image] } : {}),
    ...(category ? { "articleSection": category } : {})
  };
  const jsonLd = JSON.stringify(structuredData).replace(/</g, "\\u003c");
  return { articleHtml, jsonLd };
}

async function withNewsStoryPreview(env, requestUrl, html, slug) {
  if (!slug || slug.length > 180) return html;
  const config = await getPublicConfig(env, requestUrl);
  if (!config) return html;

  let story;
  try {
    story = await loadPublishedNewsStory(config, slug);
  } catch {
    return html;
  }
  if (!story) return html;

  const author = String(story.author_name || "HarvestHome Editorial Team").trim().slice(0, 120);
  const title = String(story.title || "News & Insights").trim().slice(0, 180) + " | HarvestHome News & Insights";
  const excerpt = String(story.excerpt || "Read this story from HarvestHome News & Insights.").trim().replace(/\s+/g, " ").slice(0, 240);
  const description = ("By " + author + " — " + excerpt).slice(0, 300);
  const rawImage = String(story.featured_image_url || "").trim();
  let image = "";
  try {
    const parsedImage = new URL(rawImage);
    if (parsedImage.protocol === "https:") image = parsedImage.href;
  } catch {}
  if (!image) image = "https://harvesthome.ng/favicon.svg";

  const canonicalUrl = new URL("/news-story/" + encodeURIComponent(String(story.slug || slug)), config.publicUrl);
  const canonical = canonicalUrl.toString();
  const rendered = renderNewsStoryHtml(story, canonical);

  html = replaceTitle(html, title);
  html = replaceMeta(html, "name", "description", excerpt);
  html = replaceMeta(html, "property", "og:title", title);
  html = replaceMeta(html, "property", "og:description", description);
  html = replaceMeta(html, "property", "og:url", canonical);
  html = replaceMeta(html, "property", "og:type", "article");
  html = replaceMeta(html, "property", "og:site_name", "HarvestHome News & Insights");
  html = replaceMeta(html, "property", "og:image", image);
  html = replaceMeta(html, "property", "og:image:secure_url", image);
  html = replaceMeta(html, "property", "og:image:alt", String(story.title || "HarvestHome news story"));
  html = replaceMeta(html, "property", "article:author", author);
  html = replaceMeta(html, "name", "author", author);
  html = replaceMeta(html, "name", "twitter:card", "summary_large_image");
  html = replaceMeta(html, "name", "twitter:title", title);
  html = replaceMeta(html, "name", "twitter:description", description);
  html = replaceMeta(html, "name", "twitter:image", image);
  html = html.replace(/<link\s+rel=["']canonical["']\s+href=["'][^"']*["']\s*\/?>/i,
    '<link rel="canonical" href="' + escapeHtml(canonical) + '">');

  // Put published article content in the initial response so search crawlers
  // can read it without depending on client-side JavaScript.
  html = html.replace(/<article\s+id=["']story["']\s+class=["']story["']>[\s\S]*?<\/article>/i,
    '<article id="story" class="story">' + rendered.articleHtml + "</article>");
  html = html.replace(/<\/head>/i,
    '<script type="application/ld+json">' + rendered.jsonLd + "</script>\n</head>");
  return html;
}


async function loadPublishedNewsStories(config, limit = 50, since = "") {
  const query = {
    status: "eq.published",
    select: "title,slug,category,author_name,excerpt,content,featured_image_url,published_at,is_breaking",
    order: "published_at.desc",
    limit: String(limit)
  };
  if (since) query.published_at = "gte." + since;
  const params = new URLSearchParams(query);
  const response = await fetch(config.supabaseUrl + "/rest/v1/news_articles?" + params.toString(), {
    headers: { apikey: config.anonKey, Authorization: "Bearer " + config.anonKey, Accept: "application/json" }
  });
  if (!response.ok) throw new Error("Published newsroom articles could not be loaded.");
  const rows = await response.json();
  return Array.isArray(rows) ? rows : [];
}

function xmlEscape(value) {
  return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

async function withNewsInsightsStories(env, requestUrl, html) {
  const config = await getPublicConfig(env, requestUrl);
  if (!config) return html;
  try {
    const stories = await loadPublishedNewsStories(config, 50);
    const cards = stories.map(story => {
      const title = String(story.title || "").trim();
      const slug = String(story.slug || "").trim();
      if (!title || !slug) return "";
      const image = safeNewsUrl(story.featured_image_url);
      const excerpt = String(story.excerpt || "").trim();
      const author = String(story.author_name || "HarvestHome Editorial Team").trim();
      const date = story.published_at && !Number.isNaN(Date.parse(story.published_at))
        ? new Date(story.published_at).toLocaleDateString("en", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" }) : "";
      const minutes = Math.max(1, Math.ceil(String(story.content || "").trim().split(" ").filter(Boolean).length / 200));
      const href = "/news-story/" + encodeURIComponent(slug);
      return '<article class="card">' +
        (image ? '<img src="' + escapeHtml(image) + '" alt="" loading="lazy">' : "") +
        '<span class="tag">' + escapeHtml(story.category || "News") + '</span>' +
        '<h3><a href="' + escapeHtml(href) + '">' + escapeHtml(title) + '</a></h3>' +
        (excerpt ? '<p>' + escapeHtml(excerpt) + '</p>' : "") +
        '<p class="story-meta">' + escapeHtml(author) + (date ? " · " + escapeHtml(date) : "") + " · " + minutes +
        ' min read</p><a class="read" href="' + escapeHtml(href) + '">Read full story →</a></article>';
    }).filter(Boolean).join("\n");
    const replacement = '<div id="published-stories" class="grid" aria-live="polite">' +
      (cards || '<div class="card"><h3>New stories are on the way</h3><p>Our newsroom is preparing its next approved articles. Please check back soon.</p></div>') +
      '</div>';
    const start = html.indexOf('<div id="published-stories" class="grid"');
    const end = start >= 0 ? html.indexOf("</div>", start) : -1;
    if (start < 0 || end < 0) return html;
    return html.slice(0, start) + replacement + html.slice(end + 6);
  } catch {
    return html;
  }
}

async function createAllNewsArticlesSitemapResponse(env, requestUrl) {
  const config = await getPublicConfig(env, requestUrl);
  if (!config) return new Response("News articles sitemap temporarily unavailable.", { status: 503 });
  try {
    const stories = [];
    const pageSize = 1000;
    // Page through every published article so older stories remain discoverable.
    // The 50,000-URL cap follows the standard sitemap protocol.
    for (let offset = 0; offset < 50000; offset += pageSize) {
      const params = new URLSearchParams({
        status: "eq.published",
        select: "slug,published_at",
        order: "published_at.desc",
        limit: String(pageSize),
        offset: String(offset)
      });
      const response = await fetch(config.supabaseUrl + "/rest/v1/news_articles?" + params.toString(), {
        headers: { apikey: config.anonKey, Authorization: "Bearer " + config.anonKey, Accept: "application/json" }
      });
      if (!response.ok) throw new Error("Published newsroom article URLs could not be loaded.");
      const rows = await response.json();
      if (!Array.isArray(rows) || rows.length === 0) break;
      stories.push(...rows);
      if (rows.length < pageSize) break;
    }

    const entries = stories.map(story => {
      const slug = String(story.slug || "").trim();
      if (!slug) return "";
      const articleUrl = new URL("/news-story/" + encodeURIComponent(slug), requestUrl.origin);
      return "  <url><loc>" + xmlEscape(articleUrl.toString()) + "</loc></url>";
    }).filter(Boolean);

    const xml = '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
      entries.join("\n") + (entries.length ? "\n" : "") + '</urlset>';
    return new Response(xml, { status: 200, headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=0, s-maxage=300" } });
  } catch {
    return new Response("News articles sitemap temporarily unavailable.", { status: 503 });
  }
}

async function createNewsSitemapResponse(env, requestUrl) {
  const config = await getPublicConfig(env, requestUrl);
  if (!config) return new Response("News sitemap temporarily unavailable.", { status: 503 });
  try {
    const cutoff = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
    const stories = await loadPublishedNewsStories(config, 1000, cutoff);
    const entries = stories.map(story => {
      const slug = String(story.slug || "").trim();
      const title = String(story.title || "").trim();
      const date = story.published_at && !Number.isNaN(Date.parse(story.published_at)) ? new Date(story.published_at).toISOString() : "";
      if (!slug || !title || !date) return "";
      const articleUrl = new URL("/news-story/" + encodeURIComponent(slug), requestUrl.origin);
      return "  <url>\n    <loc>" + xmlEscape(articleUrl.toString()) + "</loc>\n    <news:news>\n" +
        "      <news:publication><news:name>HarvestHome</news:name><news:language>en</news:language></news:publication>\n" +
        "      <news:publication_date>" + xmlEscape(date) + "</news:publication_date>\n" +
        "      <news:title>" + xmlEscape(title) + "</news:title>\n    </news:news>\n  </url>";
    }).filter(Boolean);

    const xml = '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:news="http://www.google.com/schemas/sitemap-news/0.9">\n' +
      entries.join("\n") + (entries.length ? "\n" : "") + '</urlset>';
    return new Response(xml, { status: 200, headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=0, s-maxage=300" } });
  } catch {
    return new Response("News sitemap temporarily unavailable.", { status: 503 });
  }
}

function publicStorageUrl(baseUrl, storagePath, imageKitEndpoint) {
  const value = String(storagePath || "").trim();
  if (!value) return "";
  if (/^https?:\/\//i.test(value)) return value;
  if (value.startsWith("imagekit:")) {
    const path = value.slice("imagekit:".length);
    if (/^https?:\/\//i.test(path)) return path;
    const endpoint = String(imageKitEndpoint || "https://ik.imagekit.io/eddbqpqb8").replace(/\/$/, "");
    return endpoint + (path.startsWith("/") ? path : "/" + path);
  }
  const path = value.replace(/^\/+/, "");
  return baseUrl + "/storage/v1/object/public/listing-media/" +
    path.split("/").map(part => encodeURIComponent(part)).join("/");
}

async function loadApprovedListing(config, listingId) {
  const params = new URLSearchParams({
    id: "eq." + listingId,
    status: "eq.approved",
    select: "id,title,description,price,currency,mode,country,location,category,cover_url,status,publication_plan,publish_expires_at",
    limit: "1"
  });
  const response = await fetch(config.supabaseUrl + "/rest/v1/listings?" + params.toString(), {
    headers: {
      apikey: config.anonKey,
      Authorization: "Bearer " + config.anonKey,
      Accept: "application/json"
    }
  });
  if (!response.ok) return null;
  const rows = await response.json();
  const listing = Array.isArray(rows) ? rows[0] : null;
  if (!listing || String(listing.status || "").toLowerCase() !== "approved") return null;

  const isFree = String(listing.publication_plan || "free").toLowerCase() === "free";
  if (isFree && listing.publish_expires_at && new Date(listing.publish_expires_at).getTime() <= Date.now()) return null;
  return listing;
}

async function listingImage(config, listing) {
  const cover = String(listing.cover_url || "").trim();
  if (/^https:\/\//i.test(cover)) return cover;
  if (cover && !/^https?:\/\//i.test(cover)) {
    const fromPath = publicStorageUrl(config.supabaseUrl, cover);
    if (fromPath) return fromPath;
  }

  try {
    const params = new URLSearchParams({
      listing_id: "eq." + listing.id,
      media_type: "eq.image",
      select: "storage_path",
      limit: "1"
    });
    const response = await fetch(config.supabaseUrl + "/rest/v1/listing_media?" + params.toString(), {
      headers: {
        apikey: config.anonKey,
        Authorization: "Bearer " + config.anonKey,
        Accept: "application/json"
      }
    });
    if (response.ok) {
      const rows = await response.json();
      if (Array.isArray(rows) && rows[0]?.storage_path) {
        return publicStorageUrl(config.supabaseUrl, rows[0].storage_path);
      }
    }
  } catch {}
  return "https://harvesthome.ng/favicon.svg?v=2";
}

function listingDescription(listing) {
  const category = String(listing.category || "marketplace").trim();
  return "View photos and full details for this " + category.toLowerCase() +
    " listing on HarvestHome. Open the listing to learn more and contact the seller.";
}


function formatListingPrice(listing) {
  if (listing.price === null || listing.price === undefined || listing.price === "") return "Contact seller for price";
  const amount = Number(listing.price);
  if (!Number.isFinite(amount)) return "Contact seller for price";
  const currency = String(listing.currency || "NGN").toUpperCase();
  try {
    return new Intl.NumberFormat("en-NG", { style: "currency", currency, maximumFractionDigits: 2 }).format(amount);
  } catch {
    return currency + " " + amount.toLocaleString("en-NG");
  }
}


// Server-render a small set of publicly visible listings on the homepage.
// The request uses only the public anon key, so Supabase RLS remains the
// authority for compliance, expiry, and active partner-store eligibility.
async function withPublicMarketplaceListings(env, requestUrl, html) {
  const config = await getPublicConfig(env, requestUrl);
  if (!config) return html;

  try {
    const params = new URLSearchParams({
      status: "eq.approved",
      select: "id,title,description,category,mode,price,currency,country,location,cover_url,publication_plan,publish_expires_at",
      order: "created_at.desc",
      limit: "12"
    });
    const response = await fetch(config.supabaseUrl + "/rest/v1/listings?" + params.toString(), {
      headers: {
        apikey: config.anonKey,
        Authorization: "Bearer " + config.anonKey,
        Accept: "application/json"
      }
    });
    if (!response.ok) return html;

    const rows = await response.json();
    if (!Array.isArray(rows)) return html;

    const now = Date.now();
    const listings = rows.filter(listing => {
      if (!listing || !listing.id || String(listing.status || "approved").toLowerCase() !== "approved") return false;
      const isFree = String(listing.publication_plan || "free").toLowerCase() === "free";
      const expiresAt = listing.publish_expires_at ? new Date(listing.publish_expires_at).getTime() : 0;
      return !(isFree && expiresAt && expiresAt <= now);
    });

    if (!listings.length) return html;

    const cards = listings.map(listing => {
      const id = String(listing.id);
      const title = String(listing.title || "Marketplace listing").trim().slice(0, 180);
      const category = String(listing.category || "Marketplace").trim().slice(0, 80);
      const location = [listing.location, listing.country || "Nigeria"].filter(Boolean).map(value => String(value).trim()).join(", ").slice(0, 160);
      const description = String(listing.description || "").trim().replace(/\\s+/g, " ").slice(0, 220);
      const imageValue = String(listing.cover_url || "").trim();
      const image = safeNewsUrl(imageValue) || (imageValue && !/^data:/i.test(imageValue) ? publicStorageUrl(config.supabaseUrl, imageValue) : "");
      const listingUrl = new URL("/listing/" + encodeURIComponent(id), config.publicUrl).toString();
      const price = formatListingPrice(listing);
      return '<article class="listing-card">' +
        '<a href="' + escapeHtml(listingUrl) + '" aria-label="View ' + escapeHtml(title) + '" style="display:block;color:inherit;text-decoration:none">' +
        (image ? '<div class="listing-image" style="padding:0;overflow:hidden"><img src="' + escapeHtml(image) + '" alt="' + escapeHtml(title) + '" loading="lazy" decoding="async" style="width:100%;height:220px;object-fit:cover;display:block"></div>' :
          '<div class="listing-image" style="height:170px;background:linear-gradient(135deg,#f5f7f2,#e9efe6);color:#49634f"><span aria-hidden="true">🌿</span></div>') +
        '<div class="listing-body"><span class="listing-category">' + escapeHtml(category) + '</span>' +
        '<h2 style="font-size:17px;line-height:1.3;margin:7px 0">' + escapeHtml(title) + '</h2>' +
        (location ? '<p class="location">📍 ' + escapeHtml(location) + '</p>' : '') +
        (description ? '<p class="description">' + escapeHtml(description) + '</p>' : '') +
        '<div class="listing-bottom"><strong>' + escapeHtml(price) + '</strong><span>View listing →</span></div>' +
        '</div></a></article>';
    }).join("");

    const section = '<section class="section listings-section" aria-labelledby="hh-public-listings-title">' +
      '<div class="container"><div class="section-heading"><div><span class="eyebrow">HarvestHome marketplace</span>' +
      '<h1 id="hh-public-listings-title">Available marketplace listings</h1>' +
      '<p>Explore current offers for property, products, equipment and farm produce.</p></div>' +
      '<span class="result-count">' + listings.length + ' public listings</span></div>' +
      '<div class="listing-grid">' + cards + '</div>' +
      '<p style="margin-top:18px"><a href="/marketplace-sitemap.xml">Explore marketplace listings</a></p>' +
      '</div></section>';

    // This is a crawler-readable initial response. The existing App.js still
    // takes over for visitors and retains all current search, filters and actions.
    const appStart = '<div id="app"><div style="padding:40px;font-family:system-ui,sans-serif;color:#17351f"><h1>🌿 HarvestHome</h1><p>Loading marketplace…</p></div></div>';
    if (html.includes(appStart)) return html.replace(appStart, '<div id="app">' + section + '</div>');
    return html;
  } catch {
    // A homepage listing-render failure must never block the normal app.
    return html;
  }
}

async function renderListingDetailPage(env, requestUrl, listingId) {
  const config = await getPublicConfig(env, requestUrl);
  if (!config) return new Response("Marketplace listing temporarily unavailable.", { status: 503 });
  let listing;
  try { listing = await loadApprovedListing(config, listingId); } catch {}
  if (!listing) {
    const html = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Listing unavailable | HarvestHome</title><meta name="robots" content="noindex,follow"><link rel="canonical" href="' + escapeHtml(new URL("/listing/" + encodeURIComponent(listingId), config.publicUrl).toString()) + '"></head><body style="font:16px/1.6 system-ui,sans-serif;max-width:720px;margin:12vh auto;padding:24px"><h1>Listing unavailable</h1><p>This listing may have expired, been removed or is no longer published.</p><p><a href="/">Explore HarvestHome marketplace</a></p></body></html>';
    return new Response(html, { status: 404, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=0, s-maxage=60" } });
  }

  const title = String(listing.title || "Marketplace listing").trim().slice(0, 180);
  const description = String(listing.description || listingDescription(listing)).trim().replace(/\s+/g, " ").slice(0, 500);
  const category = String(listing.category || "Marketplace").trim().slice(0, 100);
  const location = [listing.location, listing.country].filter(Boolean).map(x => String(x).trim()).join(", ").slice(0, 180);
  const mode = String(listing.mode || "Sale").trim().slice(0, 60);
  const price = formatListingPrice(listing);
  const image = await listingImage(config, listing);
  const canonical = new URL("/listing/" + encodeURIComponent(String(listing.id)), config.publicUrl).toString();
  const appUrl = new URL("/", config.publicUrl);
  appUrl.searchParams.set("listing", String(listing.id));
  appUrl.searchParams.set("shared", "listing");
  appUrl.searchParams.set("preview", "3");
  appUrl.searchParams.set("share_version", "3");
  const safeImage = safeNewsUrl(image);
  const pageTitle = title + " | HarvestHome";
  const metaDescription = (category + " · " + (location || "Nigeria") + " · " + price + ". " + description).slice(0, 300);
  const jsonLd = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "WebPage",
    "name": pageTitle,
    "description": metaDescription,
    "url": canonical,
    "mainEntity": {
      "@type": "Offer",
      "name": title,
      "description": description,
      "category": category,
      "price": listing.price === null || listing.price === undefined ? undefined : String(listing.price),
      "priceCurrency": String(listing.currency || "NGN").toUpperCase(),
      "availability": "https://schema.org/InStock",
      "url": canonical,
      ...(safeImage ? { "image": safeImage } : {}),
      "seller": { "@type": "Organization", "name": "HarvestHome marketplace seller" }
    }
  }).replace(/</g, "\\u003c");

  const page = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>' + escapeHtml(pageTitle) + '</title>' +
    '<meta name="description" content="' + escapeHtml(metaDescription) + '">' +
    '<meta name="robots" content="index,follow">' +
    '<link rel="canonical" href="' + escapeHtml(canonical) + '">' +
    '<meta property="og:title" content="' + escapeHtml(pageTitle) + '">' +
    '<meta property="og:description" content="' + escapeHtml(metaDescription) + '">' +
    '<meta property="og:type" content="product">' +
    '<meta property="og:url" content="' + escapeHtml(canonical) + '">' +
    '<meta property="og:site_name" content="HarvestHome">' +
    '<meta property="og:image" content="' + escapeHtml(safeImage || "https://harvesthome.ng/favicon.svg?v=2") + '">' +
    '<meta name="twitter:card" content="summary_large_image">' +
    '<meta name="twitter:title" content="' + escapeHtml(pageTitle) + '">' +
    '<meta name="twitter:description" content="' + escapeHtml(metaDescription) + '">' +
    '<meta name="twitter:image" content="' + escapeHtml(safeImage || "https://harvesthome.ng/favicon.svg?v=2") + '">' +
    '<script type="application/ld+json">' + jsonLd + '</script>' +
    '<style>body{margin:0;background:#f5f8f5;color:#183b27;font:16px/1.65 system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}.wrap{max-width:900px;margin:36px auto;padding:0 18px}.card{background:#fff;border:1px solid #dfe8e1;border-radius:18px;overflow:hidden;box-shadow:0 8px 28px rgba(20,60,35,.06)}.photo{display:block;width:100%;max-height:480px;object-fit:cover;background:#edf3ed}.body{padding:clamp(20px,4vw,36px)}.tag{display:inline-block;background:#eaf4ec;color:#176b3b;border-radius:30px;padding:5px 11px;font-size:13px;font-weight:800}h1{font-size:clamp(1.7rem,4vw,2.5rem);line-height:1.2;margin:14px 0}.price{font-size:1.5rem;font-weight:850;color:#176b3b;margin:12px 0}.meta{color:#5c6d61}.description{white-space:pre-wrap;overflow-wrap:anywhere;margin:22px 0}.button{display:inline-block;background:#176b3b;color:#fff;text-decoration:none;font-weight:800;padding:13px 20px;border-radius:10px}.back{display:inline-block;margin-bottom:18px;color:#176b3b;font-weight:700;text-decoration:none}.notice{font-size:13px;color:#647468;margin-top:20px}</style></head><body><main class="wrap">' +
    '<a class="back" href="/">← HarvestHome marketplace</a><article class="card">' +
    (safeImage ? '<img class="photo" src="' + escapeHtml(safeImage) + '" alt="' + escapeHtml(title) + '" fetchpriority="high">' : '') +
    '<div class="body"><span class="tag">' + escapeHtml(category) + '</span><h1>' + escapeHtml(title) + '</h1>' +
    '<p class="price">' + escapeHtml(price) + '</p><p class="meta">' + escapeHtml(mode) + (location ? ' · ' + escapeHtml(location) : '') + '</p>' +
    '<div class="description">' + escapeHtml(description || "Contact the seller for more information.") + '</div>' +
    '<a class="button" href="' + escapeHtml(appUrl.toString()) + '">Open listing and contact seller</a>' +
    '<p class="notice">Listing details and availability may change. Verify all information and transaction terms directly with the seller before making payment.</p></div></article></main></body></html>';
  return new Response(page, { status: 200, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=0, s-maxage=180" } });
}

async function withListingPreview(env, requestUrl, html, listingId) {
  if (!listingId || listingId.length > 128) return html;
  const config = await getPublicConfig(env, requestUrl);
  if (!config) return html;

  let listing;
  try {
    listing = await loadApprovedListing(config, listingId);
  } catch {
    return html;
  }

  if (!listing) {
    const unavailableTitle = "Listing unavailable | HarvestHome";
    html = replaceTitle(html, unavailableTitle);
    html = replaceMeta(html, "property", "og:title", unavailableTitle);
    html = replaceMeta(html, "name", "twitter:title", unavailableTitle);
    html = replaceMeta(html, "property", "og:description", "This listing is no longer available. Explore other offers on HarvestHome.");
    html = replaceMeta(html, "name", "twitter:description", "This listing is no longer available. Explore other offers on HarvestHome.");
    return html;
  }

  const title = String(listing.title || "Marketplace listing").trim().slice(0, 180) + " | HarvestHome";
  const description = listingDescription(listing);
  const image = await listingImage(config, listing);
  const canonicalUrl = new URL("/", config.publicUrl);
  canonicalUrl.searchParams.set("listing", String(listing.id));
  canonicalUrl.searchParams.set("shared", "listing");
  canonicalUrl.searchParams.set("preview", "3");
  canonicalUrl.searchParams.set("share_version", requestUrl.searchParams.get("share_version") || "2");
  const canonical = canonicalUrl.toString();

  html = replaceTitle(html, title);
  html = replaceMeta(html, "property", "og:title", title);
  html = replaceMeta(html, "property", "og:description", description);
  html = replaceMeta(html, "property", "og:url", canonical);
  html = replaceMeta(html, "property", "og:type", "website");
  html = replaceMeta(html, "property", "og:image", image);
  html = replaceMeta(html, "property", "og:image:secure_url", image);
  html = replaceMeta(html, "property", "og:image:alt", String(listing.title || "HarvestHome listing photo"));
  html = replaceMeta(html, "name", "twitter:card", "summary_large_image");
  html = replaceMeta(html, "name", "twitter:title", title);
  html = replaceMeta(html, "name", "twitter:description", description);
  html = replaceMeta(html, "name", "twitter:image", image);
  html = html.replace(/<link\s+rel=["']canonical["']\s+href=["'][^"']*["']\s*\/?>/i,
    '<link rel="canonical" href="' + escapeHtml(canonical) + '">');
  return html;
}


async function createMarketplaceSitemapResponse(env, requestUrl) {
  const config = await getPublicConfig(env, requestUrl);
  if (!config) return new Response("Marketplace sitemap temporarily unavailable.", { status: 503 });

  try {
    const urls = [];
    const seen = new Set();
    const pageSize = 500;
    const maxUrls = 50000;
    let offset = 0;

    while (offset < maxUrls) {
      const params = new URLSearchParams({
        status: "eq.approved",
        select: "id,publication_plan,publish_expires_at",
        order: "id.asc",
        limit: String(Math.min(pageSize, maxUrls - offset)),
        offset: String(offset)
      });
      const response = await fetch(config.supabaseUrl + "/rest/v1/listings?" + params.toString(), {
        headers: {
          apikey: config.anonKey,
          Authorization: "Bearer " + config.anonKey,
          Accept: "application/json"
        }
      });
      if (!response.ok) throw new Error("Approved marketplace listings could not be loaded.");

      const rows = await response.json();
      if (!Array.isArray(rows) || rows.length === 0) break;

      for (const listing of rows) {
        const id = String(listing?.id || "").trim();
        if (!id || seen.has(id)) continue;

        const isFree = String(listing.publication_plan || "free").toLowerCase() === "free";
        const expiresAt = listing.publish_expires_at ? new Date(listing.publish_expires_at).getTime() : 0;
        if (isFree && expiresAt && expiresAt <= Date.now()) continue;

        seen.add(id);
        const listingUrl = new URL("/listing/" + encodeURIComponent(id), config.publicUrl);
        urls.push("  <url><loc>" + escapeHtml(listingUrl.toString()) + "</loc></url>");
      }

      offset += rows.length;
      if (rows.length < pageSize) break;
    }

    // Include every currently published partner storefront so new partners are
    // discoverable automatically; removed, draft and unpublished profiles stay out.
    try {
      let partnerOffset = 0;
      const partnerPageSize = 500;
      while (partnerOffset < 50000) {
        const partnerParams = new URLSearchParams({
          is_published: "eq.true",
          removed_at: "is.null",
          select: "slug,updated_at",
          order: "slug.asc",
          limit: String(partnerPageSize),
          offset: String(partnerOffset)
        });
        const partnerResponse = await fetch(config.supabaseUrl + "/rest/v1/partner_storefronts?" + partnerParams.toString(), {
          headers: { apikey: config.anonKey, Authorization: "Bearer " + config.anonKey, Accept: "application/json" }
        });
        if (!partnerResponse.ok) break;
        const partnerRows = await partnerResponse.json();
        if (!Array.isArray(partnerRows) || partnerRows.length === 0) break;
        for (const partner of partnerRows) {
          const slug = String(partner?.slug || "").trim();
          if (!slug || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) continue;
          const partnerUrl = new URL("/partner-storefront.html", config.publicUrl);
          partnerUrl.searchParams.set("slug", slug);
          const lastmod = partner.updated_at && !Number.isNaN(Date.parse(partner.updated_at))
            ? '<lastmod>' + new Date(partner.updated_at).toISOString().slice(0, 10) + '</lastmod>'
            : "";
          urls.push("  <url><loc>" + escapeHtml(partnerUrl.toString()) + "</loc>" + lastmod + "</url>");
        }
        partnerOffset += partnerRows.length;
        if (partnerRows.length < partnerPageSize) break;
      }
    } catch {
      // Keep the existing marketplace listing sitemap available if partner discovery is temporarily unavailable.
    }

    const xml = '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
      urls.join("\n") + (urls.length ? "\n" : "") +
      '</urlset>';

    return new Response(xml, {
      status: 200,
      headers: {
        "content-type": "application/xml; charset=utf-8",
        "cache-control": "public, max-age=0, s-maxage=300"
      }
    });
  } catch {
    return new Response("Marketplace sitemap temporarily unavailable.", { status: 503 });
  }
}

async function createHarvestHomeIceServersResponse(request, env) {
  const headers = {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "vary": "Authorization"
  };
  const respond = (body, status) => new Response(JSON.stringify(body), { status, headers });
  const keyId = String(env.CF_REALTIME_TURN_KEY_ID || "").trim();
  const apiToken = String(env.CF_REALTIME_TURN_API_TOKEN || "").trim();
  if (!keyId || !apiToken) return respond({ error: "TURN relay is not configured." }, 503);

  const config = await getPublicConfig(env, new URL(request.url));
  if (!config) return respond({ error: "Authentication configuration is unavailable." }, 503);
  const authorization = request.headers.get("authorization") || "";
  if (!/^Bearer\s+\S+$/i.test(authorization)) return respond({ error: "Authentication required." }, 401);

  let authResponse;
  try {
    authResponse = await fetch(config.supabaseUrl + "/auth/v1/user", {
      headers: { apikey: config.anonKey, Authorization: authorization }
    });
  } catch {
    return respond({ error: "Could not verify the HarvestHome session." }, 502);
  }
  if (!authResponse.ok) return respond({ error: "Authentication required." }, 401);

  let turnResponse;
  try {
    turnResponse = await fetch("https://rtc.live.cloudflare.com/v1/turn/keys/" + encodeURIComponent(keyId) + "/credentials/generate-ice-servers", {
      method: "POST",
      headers: { Authorization: "Bearer " + apiToken, "Content-Type": "application/json" },
      body: JSON.stringify({ ttl: 3600 })
    });
  } catch {
    return respond({ error: "TURN relay is temporarily unavailable." }, 502);
  }
  if (!turnResponse.ok) return respond({ error: "TURN credentials could not be generated." }, 502);

  const payload = await turnResponse.json();
  const iceServers = (Array.isArray(payload.iceServers) ? payload.iceServers : []).map(server => {
    const urls = Array.isArray(server.urls)
      ? server.urls.filter(value => !/:53(?:\?|$)/.test(String(value)))
      : server.urls;
    return { ...server, urls };
  }).filter(server => server.urls && (!Array.isArray(server.urls) || server.urls.length));
  if (!iceServers.length) return respond({ error: "TURN relay returned no usable ICE servers." }, 502);
  return respond({ iceServers }, 200);
}

async function createImageKitUploadAuthResponse(request, env) {
  const url = new URL(request.url);
  const origin = request.headers.get("Origin");
  const headers = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
  const respond = (payload, status) => new Response(JSON.stringify(payload), { status, headers });
  if (origin && origin !== url.origin) return respond({ error: "Origin not allowed." }, 403);
  if (request.method !== "GET") return respond({ error: "Method not allowed." }, 405);
  const privateKey = String(env.IMAGEKIT_PRIVATE_KEY || "").trim();
  const publicKey = String(env.IMAGEKIT_PUBLIC_KEY || "").trim();
  if (!privateKey || !publicKey) return respond({ error: "ImageKit upload is not configured yet. Please contact HarvestHome support." }, 503);
  const authorization = request.headers.get("Authorization") || "";
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  if (!match) return respond({ error: "Please sign in before uploading media." }, 401);
  const config = await getPublicConfig(env, url);
  if (!config) return respond({ error: "Authentication service is unavailable." }, 503);
  let userResponse;
  try {
    userResponse = await fetch(config.supabaseUrl + "/auth/v1/user", {
      headers: { apikey: config.anonKey, Authorization: "Bearer " + match[1], Accept: "application/json" }
    });
  } catch {
    return respond({ error: "Could not verify your HarvestHome session." }, 502);
  }
  if (!userResponse.ok) return respond({ error: "Your session is invalid or has expired. Please sign in again." }, 401);
  const token = crypto.randomUUID();
  const expire = Math.floor(Date.now() / 1000) + 5 * 60;
  try {
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(privateKey), { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
    const signatureBytes = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(token + expire)));
    const signature = Array.from(signatureBytes, byte => byte.toString(16).padStart(2, "0")).join("");
    return respond({ token, expire, signature, publicKey }, 200);
  } catch {
    return respond({ error: "ImageKit upload authentication could not be generated." }, 500);
  }
}


async function createNgWhoisLookupResponse(request) {
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Access-Control-Allow-Origin": "https://harvesthome.ng",
    "Vary": "Origin"
  };
  const respond = (body, status = 200) => new Response(JSON.stringify(body), { status, headers });
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: {
      ...headers, "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type"
    }});
  }
  if (request.method !== "POST") return respond({ error: "Method not allowed." }, 405);
  let body;
  try { body = await request.json(); } catch { return respond({ error: "Invalid lookup request." }, 400); }
  const domain = String(body?.domain || "").trim().toLowerCase().replace(/\.$/, "");
  if (domain.length > 253 || !/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:ng|com\.ng|org\.ng|net\.ng|name\.ng|edu\.ng|sch\.ng|gov\.ng)$/i.test(domain)) {
    return respond({ error: "Only valid .ng registry domain names can be checked." }, 400);
  }

  // HarvestHome's own production domain is known to be registered. Keep this
  // explicit guard so a registry/RDAP false-negative can never advertise it.
  if (domain === "harvesthome.ng") {
    return respond({
      domain,
      status: "registered",
      source: "HarvestHome verified domain",
      message: "This domain is already registered and is the live HarvestHome website. It cannot be registered again."
    });
  }

  // A positive DNS answer is additional evidence that a domain is in use.
  // Treat it conservatively as registered; absence of DNS is NOT proof of availability.
  try {
    for (const type of ["A", "AAAA", "CNAME"]) {
      const dns = await fetch("https://cloudflare-dns.com/dns-query?name=" + encodeURIComponent(domain) + "&type=" + type, {
        headers: { "Accept": "application/dns-json" },
        signal: AbortSignal.timeout(5000)
      });
      if (dns.ok) {
        const result = await dns.json();
        if (Array.isArray(result.Answer) && result.Answer.length > 0) {
          return respond({
            domain,
            status: "registered",
            source: "DNS confirmation",
            message: "DNS records exist for this domain. It is treated as registered and cannot be offered for a new registration."
          });
        }
      }
    }
  } catch (error) {
    console.warn("Supplementary DNS check unavailable; continuing with NiRA RDAP", domain);
  }

  // Query NiRA's delegated RDAP service directly. IANA confirms this is
  // the authoritative RDAP base for .ng; do not use IANA's WHOIS gateway,
  // which only returns the .ng TLD delegation record.
  try {
    const lookup = await fetch("https://rdap.nic.net.ng/domain/" + encodeURIComponent(domain), {
      method: "GET",
      redirect: "follow",
      headers: { "Accept": "application/rdap+json, application/json" },
      signal: AbortSignal.timeout(12000)
    });

    if (lookup.status === 200) {
      const record = await lookup.json();
      if (record && typeof record === "object" && (record.objectClassName === "domain" || record.ldhName || record.handle)) {
        return respond({
          domain,
          status: "registered",
          source: "NiRA RDAP",
          message: "NiRA returned an existing domain registration record. This domain is not available for a new registration."
        });
      }
      console.error("NiRA RDAP returned HTTP 200 without a recognizable domain object", domain);
      return respond({ domain, status: "unknown", message: "NiRA returned an unrecognized registry response. Availability was not assumed." }, 502);
    }

    if (lookup.status === 404) {
      return respond({
        domain,
        status: "no_record",
        source: "NiRA RDAP",
        message: "NiRA returned no domain registration record. Final availability must still be confirmed by GO54 before payment or registration."
      });
    }

    if (lookup.status === 429) {
      return respond({ domain, status: "unknown", message: "NiRA is temporarily rate-limiting registry lookups. Please try again later." }, 429);
    }

    console.error("NiRA RDAP lookup HTTP status", lookup.status, domain);
    return respond({ domain, status: "unknown", message: "NiRA's registry lookup is temporarily unavailable. Availability was not assumed." }, 502);
  } catch (error) {
    console.error("NiRA RDAP lookup error", domain, error instanceof Error ? error.message : String(error));
    return respond({ domain, status: "unknown", message: "NiRA's registry could not be reached. Availability was not assumed." }, 502);
  }
}

async function createDomainRdapLookupResponse(request) {
  const cors = { "Content-Type":"application/json; charset=utf-8", "Cache-Control":"no-store", "Access-Control-Allow-Origin":"https://harvesthome.ng", "Vary":"Origin" };
  const respond=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:cors});
  if(request.method==="OPTIONS") return new Response(null,{status:204,headers:{...cors,"Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Allow-Headers":"Content-Type"}});
  if(request.method!=="POST") return respond({error:"Method not allowed."},405);
  let body; try{body=await request.json();}catch{return respond({error:"Enter a valid domain name."},400);}
  const domain=String(body?.domain||"").trim().toLowerCase().replace(/\.$/,"");
  if(domain.length>253||domain.length<4||!domain.includes(".")||!/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain))
    return respond({error:"Enter a complete domain name, such as example.com. International characters are not supported in this check yet."},400);
  try{
    const bootstrap=await fetch("https://rdap.org/domain/"+encodeURIComponent(domain),{method:"GET",redirect:"manual",headers:{Accept:"application/rdap+json, application/json"},signal:AbortSignal.timeout(8000)});
    if(bootstrap.status===404) return respond({domain,status:"unsupported",message:"A public RDAP lookup service is not available for this extension. Ask the registrar to confirm availability."});
    if([301,302,303,307,308].includes(bootstrap.status)){
      const location=bootstrap.headers.get("Location"); if(!location)return respond({domain,status:"unknown",message:"The registry lookup could not be completed. Please try again."},502);
      const target=new URL(location,"https://rdap.org"); if(target.protocol!=="https:"||target.username||target.password)return respond({domain,status:"unknown",message:"The registry returned an invalid lookup destination."},502);
      const record=await fetch(target.toString(),{method:"GET",redirect:"follow",headers:{Accept:"application/rdap+json, application/json"},signal:AbortSignal.timeout(8000)});
      if(record.status===200)return respond({domain,status:"registered",message:"A public registration record exists. This domain is not available for a new registration."});
      if(record.status===404)return respond({domain,status:"no_record",message:"No public registration record was found. This is only a preliminary indication—not confirmation that the domain can be registered."});
      if(record.status===429)return respond({domain,status:"rate_limited",message:"The registry lookup is temporarily rate-limited. Please try again later."},429);
      return respond({domain,status:"unknown",message:"The registry could not confirm the domain status. Please try again or contact support."},502);
    }
    if(bootstrap.status===429)return respond({domain,status:"rate_limited",message:"The public lookup is temporarily rate-limited. Please try again later."},429);
    return respond({domain,status:"unknown",message:"The public registration lookup is temporarily unavailable."},502);
  }catch{return respond({domain,status:"unknown",message:"The public registration lookup timed out or could not be reached. No availability conclusion was made."},502);}
}


// Read-only WhoGoHost TLD pricing diagnostic. Admin-only; no registrar credentials,
// availability checks, registrations, renewals, payments, or wallet operations.
async function createGo54TldPricingResponse(request, env) {
  const headers = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "vary": "Authorization" };
  const respond = (body, status) => new Response(JSON.stringify(body), { status, headers });
  if (request.method !== "GET") return respond({ error: "Method not allowed." }, 405);
  const match = (request.headers.get("Authorization") || "").match(/^Bearer\s+(.+)$/i);
  if (!match) return respond({ error: "Administrator sign-in is required." }, 401);
  const config = await getPublicConfig(env, new URL(request.url));
  if (!config) return respond({ error: "HarvestHome authentication is unavailable." }, 503);
  let user;
  try {
    const auth = await fetch(config.supabaseUrl + "/auth/v1/user", {
      headers: { apikey: config.anonKey, Authorization: "Bearer " + match[1], Accept: "application/json" },
      signal: AbortSignal.timeout(8000)
    });
    if (!auth.ok) return respond({ error: "Your session is invalid. Please sign in again." }, 401);
    user = await auth.json();
  } catch {
    return respond({ error: "Could not verify your HarvestHome session." }, 502);
  }
  if (!user?.id) return respond({ error: "Administrator sign-in is required." }, 401);
  try {
    const profileUrl = config.supabaseUrl + "/rest/v1/profiles?id=eq." + encodeURIComponent(user.id) + "&select=role&limit=1";
    const profile = await fetch(profileUrl, {
      headers: { apikey: config.anonKey, Authorization: "Bearer " + match[1], Accept: "application/json" },
      signal: AbortSignal.timeout(8000)
    });
    if (!profile.ok) return respond({ error: "Administrator permission could not be confirmed." }, 403);
    const rows = await profile.json();
    if (!Array.isArray(rows) || rows[0]?.role !== "Admin") return respond({ error: "Administrator access is required." }, 403);
  } catch {
    return respond({ error: "Administrator permission could not be confirmed." }, 403);
  }
  // GO54 requires the reseller email and a fresh hourly HMAC token on every
  // request. Keep both permanent credentials in Cloudflare Worker secrets.
  const apiKey = String(env.GO54_API_KEY || "").trim();
  const resellerEmail = String(env.GO54_RESELLER_EMAIL || "").trim();
  if (!apiKey || !resellerEmail) {
    return respond({ error: "GO54 pricing authentication is not configured. Confirm the two GO54 Worker secrets." }, 503);
  }
  try {
    const now = new Date();
    const pad2 = value => String(value).padStart(2, "0");
    const utcHour = pad2(now.getUTCFullYear() % 100) + "-" +
      pad2(now.getUTCMonth() + 1) + "-" + pad2(now.getUTCDate()) + " " +
      pad2(now.getUTCHours());
    const message = resellerEmail + ":" + utcHour;
    const hmacKey = await crypto.subtle.importKey(
      "raw", new TextEncoder().encode(apiKey), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
    );
    const digest = new Uint8Array(await crypto.subtle.sign("HMAC", hmacKey, new TextEncoder().encode(message)));
    const hexDigest = Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
    // GO54's documented PHP example base64-encodes the hexadecimal hash string.
    const token = btoa(hexDigest);
    const upstream = await fetch("https://www.whogohost.com/host/modules/addons/DomainsReseller/api/index.php/tlds/pricing", {
      method: "GET",
      headers: { Accept: "application/json", username: resellerEmail, token },
      signal: AbortSignal.timeout(10000)
    });
    if (!upstream.ok) return respond({ error: "WhoGoHost pricing feed returned HTTP " + upstream.status + "." }, 502);
    const contentType = upstream.headers.get("content-type") || "";
    const raw = await upstream.text();
    if (raw.length > 500000) return respond({ error: "WhoGoHost pricing response exceeded the safe size limit." }, 502);
    let data;
    try { data = JSON.parse(raw); } catch {
      return respond({ error: "WhoGoHost did not return valid JSON. No response content was displayed." }, 502);
    }
    return respond({
      provider: "WhoGoHost",
      retrieved_at: new Date().toISOString(),
      upstream_content_type: contentType,
      price_category: "unverified — compare with reseller panel before customer display",
      checkout_enabled: false,
      availability_check_enabled: false,
      data
    }, 200);
  } catch {
    return respond({ error: "WhoGoHost pricing feed could not be reached. Please try again later." }, 502);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);


    if (request.method === "GET" && (url.pathname === "/domains-pricing-admin" || url.pathname === "/domains-pricing-admin.html")) {
      const assetResponse = await env.ASSETS.fetch(new Request(new URL("/domains-pricing-admin.html", url), {
        method: "GET", headers: { Accept: "text/html" }
      }));
      if (!assetResponse.ok) return assetResponse;
      const headers = new Headers(assetResponse.headers);
      headers.set("content-type", "text/html; charset=utf-8");
      headers.set("X-Robots-Tag", "noindex, nofollow");
      headers.set("cache-control", "private, no-store");
      return new Response(assetResponse.body, { status: assetResponse.status, headers });
    }

    if (url.pathname === "/api/domains/tld-pricing") {
      return createGo54TldPricingResponse(request, env);
    }

    if (url.pathname === "/api/domains/whois-ng") {
      return createNgWhoisLookupResponse(request);
    }

    if (url.pathname === "/api/domains/rdap-lookup") {
      return createDomainRdapLookupResponse(request);
    }

    if (url.pathname === "/api/imagekit/auth") {
      return createImageKitUploadAuthResponse(request, env);
    }

    // Authenticated users receive short-lived TURN credentials only. The long-lived
    // Cloudflare TURN key and API token remain in Worker secrets, never in the browser.
    if (request.method === "GET" && url.pathname === "/api/rtc/ice-servers") {
      return createHarvestHomeIceServersResponse(request, env);
    }

    // Never expose database migration drafts or internal Supabase project files as static assets.
    if (url.pathname.startsWith("/supabase/")) {
      return new Response("Not found", { status: 404 });
    }

    // Keep the Supabase password-recovery route working through the SPA.
    if (url.pathname === "/update-password") {
      const appUrl = new URL("/", request.url);
      return env.ASSETS.fetch(new Request(appUrl, request));
    }


    if (request.method === "GET" && url.pathname === "/marketplace-sitemap.xml") {
      return createMarketplaceSitemapResponse(env, url);
    }


    // Render published partner details and SEO metadata in the initial HTML
    // response so Google and social crawlers do not depend on client-side JS.
    const partnerSlug = url.searchParams.get("slug");
    if (request.method === "GET" && (url.pathname === "/partner-storefront.html" || url.pathname === "/partner-storefront") && partnerSlug) {
      // Reject malformed storefront slugs instead of serving the generic noindex page.
      // This prevents broken/script-fragment URLs from being treated as valid storefront pages.
      if (partnerSlug.length > 180 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(partnerSlug)) {
        return new Response("Partner storefront not found.", {
          status: 404,
          headers: {
            "content-type": "text/plain; charset=utf-8",
            "cache-control": "public, max-age=300",
            "X-Robots-Tag": "noindex, nofollow"
          }
        });
      }
      const assetResponse = await env.ASSETS.fetch(new Request(new URL("/partner-storefront.html", url).toString(), {
        method: "GET",
        headers: { Accept: "text/html" }
      }));
      if (!assetResponse.ok) return assetResponse;
      let html = await assetResponse.text();
      let partnerSeoApplied = false;
      try {
        const seoHtml = await withPartnerStorefrontSeo(env, url, html, partnerSlug, request.headers.get("user-agent") || "");
        partnerSeoApplied = seoHtml !== html;
        html = seoHtml;
      } catch {}
      const headers = new Headers(assetResponse.headers);
      headers.set("X-HH-Partner-SEO", partnerSeoApplied ? "applied" : "not-applied");
      if (partnerSeoApplied) headers.set("X-Robots-Tag", "index, follow");
      headers.delete("content-length");
      headers.delete("content-encoding");
      headers.delete("etag");
      headers.delete("last-modified");
      headers.set("content-type", "text/html; charset=utf-8");
      headers.set("cache-control", "public, max-age=0, s-maxage=30");
      return new Response(html, { status: assetResponse.status, headers });
    }

    if (request.method === "GET" && ["/editorial-policy", "/editorial-policy.html", "/corrections-policy", "/corrections-policy.html"].includes(url.pathname)) {
      const policyFile = url.pathname.startsWith("/editorial-policy") ? "/editorial-policy.html" : "/corrections-policy.html";
      const assetResponse = await env.ASSETS.fetch(new Request(new URL(policyFile, url), {
        method: "GET",
        headers: { Accept: "text/html" }
      }));
      if (!assetResponse.ok) return assetResponse;
      const headers = new Headers(assetResponse.headers);
      headers.set("content-type", "text/html; charset=utf-8");
      headers.set("cache-control", "public, max-age=0, s-maxage=300");
      return new Response(assetResponse.body, { status: assetResponse.status, headers });
    }

    if (request.method === "GET" && url.pathname === "/news-articles-sitemap.xml") {
      return createAllNewsArticlesSitemapResponse(env, url);
    }

    if (request.method === "GET" && url.pathname === "/news-sitemap.xml") {
      return createNewsSitemapResponse(env, url);
    }

    if (request.method === "GET" && (url.pathname === "/news-insights" || url.pathname === "/news-insights.html")) {
      const pageUrl = new URL("/news-insights.html", url);
      const assetResponse = await env.ASSETS.fetch(new Request(pageUrl, { method: "GET", headers: { Accept: "text/html" } }));
      if (!assetResponse.ok) return assetResponse;
      let html = await assetResponse.text();
      try { html = await withNewsInsightsStories(env, url, html); } catch {}
      const headers = new Headers(assetResponse.headers);
      headers.delete("content-length");
      headers.delete("content-encoding");
      headers.delete("etag");
      headers.delete("last-modified");
      headers.set("content-type", "text/html; charset=utf-8");
      headers.set("cache-control", "public, max-age=0, s-maxage=120");
      return new Response(html, { status: assetResponse.status, headers });
    }


    // Public homepage HTML includes crawlable links to current marketplace listings.
    // Shared-listing URLs continue through the dedicated preview route below.
    if (request.method === "GET" && url.pathname === "/" && !url.searchParams.has("listing") && !url.searchParams.has("shared")) {
      const assetResponse = await env.ASSETS.fetch(new Request(new URL("/", url).toString(), {
        method: "GET",
        headers: { Accept: "text/html" }
      }));
      if (!assetResponse.ok) return assetResponse;

      let html = await assetResponse.text();
      try { html = await withPublicMarketplaceListings(env, url, html); } catch {}
      const headers = new Headers(assetResponse.headers);
      headers.delete("content-length");
      headers.delete("content-encoding");
      headers.delete("etag");
      headers.delete("last-modified");
      headers.set("content-type", "text/html; charset=utf-8");
      headers.set("cache-control", "public, max-age=0, s-maxage=120");
      return new Response(html, { status: assetResponse.status, headers });
    }

    // Public, server-rendered listing detail URLs. Existing query-string share links remain supported below.
    const listingPathMatch = url.pathname.match(/^\/listing\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/?$/i);
    if (request.method === "GET" && listingPathMatch) {
      return renderListingDetailPage(env, url, listingPathMatch[1]);
    }

    // Social crawlers do not run marketplace JavaScript. Serve the same app
    // HTML with listing-specific Open Graph/Twitter metadata for share URLs.
    const listingId = url.searchParams.get("listing");
    const isSharedListing = url.searchParams.get("shared") === "listing" && listingId;
    if (request.method === "GET" && url.pathname === "/" && isSharedListing) {
      const assetResponse = await env.ASSETS.fetch(new Request(new URL("/", url).toString(), {
        method: "GET",
        headers: { Accept: "text/html" }
      }));
      if (!assetResponse.ok) return assetResponse;

      let html = await assetResponse.text();
      try {
        html = await withListingPreview(env, url, html, listingId);
      } catch {
        // A preview metadata failure must not prevent the marketplace from opening.
      }

      const headers = new Headers(assetResponse.headers);
      headers.delete("content-length");
      headers.delete("content-encoding");
      headers.delete("etag");
      headers.delete("last-modified");
      headers.set("content-type", "text/html; charset=utf-8");
      headers.set("cache-control", "public, max-age=0, s-maxage=300");
      return new Response(html, { status: assetResponse.status, headers });
    }

    // News/social crawlers need server-rendered Open Graph metadata; they do not run page JavaScript.
    if (request.method === "GET" && url.pathname === "/news-story.html" && !url.searchParams.get("slug")) {
      return Response.redirect(new URL("/news-insights", url), 302);
    }
    const pathStoryMatch = url.pathname.match(/^\/news-story\/([a-z0-9]+(?:-[a-z0-9]+)*)\/?$/i);
    const newsSlug = url.searchParams.get("slug") || (pathStoryMatch ? decodeURIComponent(pathStoryMatch[1]) : "");
    if (request.method === "GET" && newsSlug && (url.pathname === "/news-story.html" || pathStoryMatch)) {
      const assetResponse = await env.ASSETS.fetch(new Request(new URL("/news-story.html", url).toString(), {
        method: "GET",
        headers: { Accept: "text/html" }
      }));
      if (!assetResponse.ok) return assetResponse;

      let html = await assetResponse.text();
      try {
        html = await withNewsStoryPreview(env, url, html, newsSlug);
      } catch {
        // A news preview metadata failure must not prevent the story page from opening.
      }

      const headers = new Headers(assetResponse.headers);
      headers.delete("content-length");
      headers.delete("content-encoding");
      headers.delete("etag");
      headers.delete("last-modified");
      headers.set("content-type", "text/html; charset=utf-8");
      headers.set("cache-control", "public, max-age=0, s-maxage=60");
      return new Response(html, { status: assetResponse.status, headers });
    }

    return env.ASSETS.fetch(request);
  }
};
