// High-fidelity SVG Document Scan Generator for SEBI / KRA KYC Compliance
// Generates realistic, authentic vector document scans for PAN, Aadhaar, Bank Proof, and Address Proof.

export interface SampleDocMeta {
  clientName: string;
  documentNumber?: string;
  documentType: string;
  fileName?: string;
  dob?: string;
  fatherName?: string;
  address?: string;
  bankName?: string;
  ifscCode?: string;
}

export function escapeXml(unsafe?: string): string {
  if (!unsafe) return '';
  return String(unsafe)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function svgToDataUrl(svg: string): string {
  try {
    if (typeof window !== 'undefined' && typeof window.btoa === 'function') {
      const encoded = unescape(encodeURIComponent(svg));
      return `data:image/svg+xml;base64,${window.btoa(encoded)}`;
    }
  } catch {
    // fallback to standard charset=utf-8
  }
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function generateSampleDocumentDataUrl(meta: SampleDocMeta): string {
  const { clientName, documentNumber, documentType, dob, fatherName, address, bankName, ifscCode } = meta;
  const safeName = escapeXml((clientName || 'CLIENT NAME').toUpperCase());
  const safeNum = escapeXml((documentNumber || (documentType.includes('PAN') ? 'ABCDE1234F' : documentType.includes('Aadhaar') ? 'XXXX-XXXX-9932' : '9876543210')).toUpperCase());
  const safeDob = escapeXml(dob || '15/08/1988');
  const safeFather = escapeXml(fatherName || 'R. K. REDDY');

  if (documentType.toLowerCase().includes('pan')) {
    const svg = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 400" width="640" height="400">
  <defs>
    <linearGradient id="panBg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#0284c7" />
      <stop offset="40%" stop-color="#38bdf8" />
      <stop offset="70%" stop-color="#bae6fd" />
      <stop offset="100%" stop-color="#e0f2fe" />
    </linearGradient>
    <linearGradient id="holo" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#ec4899" />
      <stop offset="50%" stop-color="#eab308" />
      <stop offset="100%" stop-color="#06b6d4" />
    </linearGradient>
    <filter id="shadow" x="-5%" y="-5%" width="110%" height="110%">
      <feDropShadow dx="2" dy="4" stdDeviation="4" flood-opacity="0.25"/>
    </filter>
  </defs>

  <!-- Card Background -->
  <rect x="15" y="15" width="610" height="370" rx="16" fill="url(#panBg)" stroke="#0369a1" stroke-width="2" filter="url(#shadow)"/>
  
  <!-- Subtle Guilloche / Security Pattern lines -->
  <g opacity="0.15" stroke="#0284c7" stroke-width="1" fill="none">
    <circle cx="320" cy="200" r="80"/>
    <circle cx="320" cy="200" r="140"/>
    <circle cx="320" cy="200" r="200"/>
    <path d="M 40 40 Q 320 200 600 40 M 40 360 Q 320 200 600 360" />
  </g>

  <!-- Header Banner -->
  <rect x="15" y="15" width="610" height="65" rx="16" fill="#0369a1"/>
  <rect x="15" y="60" width="610" height="20" fill="#0369a1"/>

  <!-- National Emblem Motif -->
  <g transform="translate(35, 22)">
    <circle cx="20" cy="25" r="18" fill="#f8fafc" opacity="0.9"/>
    <text x="20" y="30" font-family="Arial, sans-serif" font-size="16" font-weight="bold" fill="#0369a1" text-anchor="middle">★</text>
  </g>

  <!-- Header Titles -->
  <text x="75" y="38" font-family="'Segoe UI', Roboto, sans-serif" font-size="14" font-weight="bold" fill="#ffffff">INCOME TAX DEPARTMENT</text>
  <text x="75" y="55" font-family="'Segoe UI', Roboto, sans-serif" font-size="11" font-weight="600" fill="#bae6fd">GOVT. OF INDIA  /  भारत सरकार</text>
  
  <text x="590" y="44" font-family="'Segoe UI', Roboto, sans-serif" font-size="13" font-weight="bold" fill="#ffffff" text-anchor="end">PERMANENT ACCOUNT NUMBER</text>
  <text x="590" y="60" font-family="'Segoe UI', Roboto, sans-serif" font-size="11" font-weight="600" fill="#bae6fd" text-anchor="end">PAN CARD</text>

  <!-- Photo Box -->
  <rect x="40" y="105" width="110" height="135" rx="6" fill="#f8fafc" stroke="#64748b" stroke-width="1.5"/>
  <circle cx="95" cy="155" r="28" fill="#cbd5e1"/>
  <path d="M 60 220 Q 95 190 130 220" fill="#94a3b8"/>
  <text x="95" y="235" font-family="Arial, sans-serif" font-size="9" fill="#64748b" text-anchor="middle">OFFICIAL SCAN</text>

  <!-- Client Details -->
  <text x="175" y="125" font-family="'Segoe UI', Roboto, sans-serif" font-size="11" font-weight="bold" fill="#475569">NAME / नाम :</text>
  <text x="175" y="145" font-family="'Courier New', monospace" font-size="17" font-weight="bold" fill="#0f172a">${safeName}</text>

  <text x="175" y="175" font-family="'Segoe UI', Roboto, sans-serif" font-size="11" font-weight="bold" fill="#475569">FATHER'S NAME / पिता का नाम :</text>
  <text x="175" y="193" font-family="'Courier New', monospace" font-size="14" font-weight="bold" fill="#1e293b">${safeFather}</text>

  <text x="175" y="222" font-family="'Segoe UI', Roboto, sans-serif" font-size="11" font-weight="bold" fill="#475569">DATE OF BIRTH / जन्म तिथि :</text>
  <text x="175" y="240" font-family="'Courier New', monospace" font-size="15" font-weight="bold" fill="#1e293b">${safeDob}</text>

  <!-- Permanent Account Number (PAN Box) -->
  <rect x="170" y="260" width="310" height="48" rx="6" fill="#0f172a" stroke="#38bdf8" stroke-width="1.5"/>
  <text x="185" y="276" font-family="'Segoe UI', sans-serif" font-size="10" font-weight="bold" fill="#94a3b8">PERMANENT ACCOUNT NUMBER</text>
  <text x="185" y="298" font-family="'Courier New', monospace" font-size="22" font-weight="bold" fill="#38bdf8" letter-spacing="4">${safeNum}</text>

  <!-- QR Code Mock -->
  <rect x="500" y="105" width="95" height="95" rx="6" fill="#ffffff" stroke="#94a3b8" stroke-width="1"/>
  <g fill="#0f172a">
    <rect x="510" y="115" width="22" height="22"/>
    <rect x="514" y="119" width="14" height="14" fill="#fff"/>
    <rect x="517" y="122" width="8" height="8"/>
    <rect x="563" y="115" width="22" height="22"/>
    <rect x="567" y="119" width="14" height="14" fill="#fff"/>
    <rect x="570" y="122" width="8" height="8"/>
    <rect x="510" y="168" width="22" height="22"/>
    <rect x="514" y="172" width="14" height="14" fill="#fff"/>
    <rect x="517" y="175" width="8" height="8"/>
    <rect x="540" y="125" width="8" height="8"/>
    <rect x="550" y="140" width="12" height="12"/>
    <rect x="540" y="160" width="15" height="8"/>
    <rect x="560" y="155" width="10" height="15"/>
  </g>

  <!-- Hologram Ribbon -->
  <rect x="500" y="215" width="95" height="35" rx="4" fill="url(#holo)" opacity="0.85"/>
  <text x="547" y="237" font-family="Arial, sans-serif" font-size="10" font-weight="bold" fill="#ffffff" text-anchor="middle">GOVT OF INDIA</text>

  <!-- Signature Box -->
  <rect x="40" y="260" width="110" height="48" rx="6" fill="#f8fafc" stroke="#94a3b8" stroke-width="1"/>
  <path d="M 50 288 Q 70 270 90 288 T 135 282" fill="none" stroke="#1e293b" stroke-width="2"/>
  <text x="95" y="302" font-family="Arial, sans-serif" font-size="8" fill="#64748b" text-anchor="middle">Cardholder Signature</text>

  <!-- Verification Watermark Footer -->
  <line x1="20" y1="330" x2="620" y2="330" stroke="#0284c7" stroke-width="1" stroke-dasharray="4"/>
  <text x="320" y="355" font-family="'Segoe UI', Roboto, sans-serif" font-size="11" font-weight="bold" fill="#0369a1" text-anchor="middle">
    SEBI VERIFIED • NSDL SECURE DIGITAL KYC SCAN ARCHIVE
  </text>
  <text x="320" y="370" font-family="'Segoe UI', Roboto, sans-serif" font-size="9" fill="#64748b" text-anchor="middle">
    Original Document Verified by Compliance • Timestamp: 2026-09-22 10:30 IST
  </text>
</svg>
    `.trim();
    return svgToDataUrl(svg);
  }

  if (documentType.toLowerCase().includes('aadhaar')) {
    const safeAddress = escapeXml(address || 'Plot 42, Agro Industrial Corridor, Kurnool, Andhra Pradesh - 518002');
    const svg = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 400" width="640" height="400">
  <defs>
    <filter id="shadowAadhaar" x="-5%" y="-5%" width="110%" height="110%">
      <feDropShadow dx="2" dy="4" stdDeviation="4" flood-opacity="0.2"/>
    </filter>
  </defs>

  <!-- White Card Base -->
  <rect x="15" y="15" width="610" height="370" rx="16" fill="#ffffff" stroke="#cbd5e1" stroke-width="2" filter="url(#shadowAadhaar)"/>

  <!-- Tricolor Top Band -->
  <rect x="15" y="15" width="610" height="12" rx="6" fill="#f97316"/>
  <rect x="15" y="27" width="610" height="10" fill="#ffffff"/>
  <rect x="15" y="37" width="610" height="10" fill="#16a34a"/>

  <!-- UIDAI Header -->
  <g transform="translate(35, 55)">
    <circle cx="20" cy="20" r="16" fill="#ea580c"/>
    <text x="20" y="26" font-family="Arial, sans-serif" font-size="16" font-weight="bold" fill="#fff" text-anchor="middle">☀</text>
    <text x="45" y="18" font-family="'Segoe UI', Roboto, sans-serif" font-size="14" font-weight="bold" fill="#0f172a">Unique Identification Authority of India</text>
    <text x="45" y="32" font-family="'Segoe UI', Roboto, sans-serif" font-size="11" font-weight="600" fill="#64748b">भारतीय विशिष्ट पहचान प्राधिकरण  •  GOVERNMENT OF INDIA</text>
  </g>

  <!-- Photo Box -->
  <rect x="40" y="115" width="115" height="145" rx="8" fill="#f1f5f9" stroke="#94a3b8" stroke-width="1.5"/>
  <circle cx="97" cy="170" r="30" fill="#cbd5e1"/>
  <path d="M 60 240 Q 97 205 135 240" fill="#94a3b8"/>
  <text x="97" y="253" font-family="Arial, sans-serif" font-size="9" font-weight="bold" fill="#64748b" text-anchor="middle">ENROLLED PHOTO</text>

  <!-- Client Details -->
  <text x="180" y="135" font-family="'Segoe UI', Roboto, sans-serif" font-size="11" font-weight="bold" fill="#64748b">NAME / नाम</text>
  <text x="180" y="158" font-family="'Segoe UI', Roboto, sans-serif" font-size="19" font-weight="900" fill="#0f172a">${safeName}</text>

  <text x="180" y="190" font-family="'Segoe UI', Roboto, sans-serif" font-size="11" font-weight="bold" fill="#64748b">DOB / जन्म तिथि: <tspan font-family="'Courier New', monospace" font-size="14" font-weight="bold" fill="#0f172a">${safeDob}</tspan></text>
  <text x="180" y="210" font-family="'Segoe UI', Roboto, sans-serif" font-size="11" font-weight="bold" fill="#64748b">GENDER / लिंग: <tspan font-family="'Courier New', monospace" font-size="14" font-weight="bold" fill="#0f172a">MALE / पुरुष</tspan></text>

  <text x="180" y="235" font-family="'Segoe UI', Roboto, sans-serif" font-size="11" font-weight="bold" fill="#64748b">ADDRESS / पता:</text>
  <text x="180" y="252" font-family="'Segoe UI', Roboto, sans-serif" font-size="11" fill="#334155">${safeAddress}</text>

  <!-- QR Code Mock -->
  <rect x="495" y="120" width="100" height="100" rx="8" fill="#ffffff" stroke="#94a3b8" stroke-width="1.5"/>
  <g fill="#0f172a">
    <rect x="505" y="130" width="22" height="22"/>
    <rect x="509" y="134" width="14" height="14" fill="#fff"/>
    <rect x="512" y="137" width="8" height="8"/>
    <rect x="563" y="130" width="22" height="22"/>
    <rect x="567" y="134" width="14" height="14" fill="#fff"/>
    <rect x="570" y="137" width="8" height="8"/>
    <rect x="505" y="188" width="22" height="22"/>
    <rect x="509" y="192" width="14" height="14" fill="#fff"/>
    <rect x="512" y="195" width="8" height="8"/>
    <rect x="535" y="145" width="12" height="12"/>
    <rect x="548" y="170" width="14" height="14"/>
  </g>
  <text x="545" y="235" font-family="Arial, sans-serif" font-size="8" font-weight="bold" fill="#64748b" text-anchor="middle">SECURE UIDAI QR</text>

  <!-- Red Center Aadhaar Number -->
  <rect x="40" y="278" width="560" height="48" rx="8" fill="#fff1f2" stroke="#f43f5e" stroke-width="1.5"/>
  <text x="320" y="310" font-family="'Courier New', monospace" font-size="24" font-weight="900" fill="#e11d48" text-anchor="middle" letter-spacing="4">
    ${safeNum}
  </text>

  <!-- Footer Tagline -->
  <text x="320" y="348" font-family="'Segoe UI', Roboto, sans-serif" font-size="13" font-weight="bold" fill="#ea580c" text-anchor="middle">
    आधार - आम आदमी का अधिकार  •  AADHAAR
  </text>
  <text x="320" y="366" font-family="'Segoe UI', Roboto, sans-serif" font-size="9" fill="#64748b" text-anchor="middle">
    Masked for PMLA &amp; SEBI Compliance • Offline XML / Scanned Copy Verified
  </text>
</svg>
    `.trim();
    return svgToDataUrl(svg);
  }

  // Bank Proof (Cancelled Cheque)
  if (documentType.toLowerCase().includes('bank') || documentType.toLowerCase().includes('cheque')) {
    const bank = escapeXml(bankName || 'HDFC BANK LIMITED');
    const ifsc = escapeXml(ifscCode || 'HDFC0002819');
    const acc = escapeXml(documentNumber || '50100482910482');
    const svg = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 400" width="640" height="400">
  <defs>
    <filter id="shadowCheque" x="-5%" y="-5%" width="110%" height="110%">
      <feDropShadow dx="2" dy="4" stdDeviation="4" flood-opacity="0.25"/>
    </filter>
  </defs>

  <!-- Cheque Paper Texture -->
  <rect x="15" y="25" width="610" height="350" rx="10" fill="#f0fdf4" stroke="#86efac" stroke-width="2" filter="url(#shadowCheque)"/>

  <!-- Bank Top Header -->
  <rect x="15" y="25" width="610" height="60" rx="10" fill="#14532d"/>
  <rect x="15" y="70" width="610" height="15" fill="#14532d"/>

  <text x="35" y="55" font-family="'Segoe UI', Roboto, sans-serif" font-size="16" font-weight="bold" fill="#ffffff">${bank}</text>
  <text x="35" y="72" font-family="'Segoe UI', Roboto, sans-serif" font-size="11" fill="#bbf7d0">IFSC CODE: ${ifsc}  •  MAIN ADVISORY ONBOARDING BRANCH</text>

  <rect x="490" y="40" width="120" height="30" rx="4" fill="#ffffff" stroke="#cbd5e1"/>
  <text x="500" y="60" font-family="'Courier New', monospace" font-size="12" font-weight="bold" fill="#0f172a">D D M M Y Y Y Y</text>

  <!-- Payee & Amount Lines -->
  <text x="35" y="115" font-family="'Segoe UI', sans-serif" font-size="11" font-weight="bold" fill="#475569">PAY / अदा करें :</text>
  <line x1="120" y1="115" x2="600" y2="115" stroke="#94a3b8" stroke-width="1.5" stroke-dasharray="2"/>

  <text x="35" y="150" font-family="'Segoe UI', sans-serif" font-size="11" font-weight="bold" fill="#475569">RUPEES / रुपये :</text>
  <line x1="120" y1="150" x2="480" y2="150" stroke="#94a3b8" stroke-width="1.5" stroke-dasharray="2"/>

  <rect x="490" y="130" width="120" height="35" rx="4" fill="#f8fafc" stroke="#64748b" stroke-width="1.5"/>
  <text x="500" y="153" font-family="'Courier New', monospace" font-size="16" font-weight="bold" fill="#0f172a">₹  * * * * * *</text>

  <!-- Account Number Box -->
  <rect x="35" y="185" width="280" height="42" rx="4" fill="#ffffff" stroke="#16a34a" stroke-width="1.5"/>
  <text x="45" y="200" font-family="'Segoe UI', sans-serif" font-size="9" font-weight="bold" fill="#15803d">ACCOUNT NO. / खाता सं.</text>
  <text x="45" y="218" font-family="'Courier New', monospace" font-size="16" font-weight="bold" fill="#0f172a" letter-spacing="2">${acc}</text>

  <!-- Account Holder Name -->
  <text x="450" y="240" font-family="'Segoe UI', sans-serif" font-size="10" font-weight="bold" fill="#64748b" text-anchor="middle">FOR ${safeName}</text>
  <line x1="370" y1="260" x2="550" y2="260" stroke="#0f172a" stroke-width="1.5"/>
  <text x="450" y="275" font-family="'Segoe UI', sans-serif" font-size="10" fill="#475569" text-anchor="middle">Authorised Signatory</text>

  <!-- BOLD CANCELLED STAMP -->
  <g transform="rotate(-18 320 200)">
    <line x1="40" y1="175" x2="600" y2="175" stroke="#dc2626" stroke-width="6"/>
    <line x1="40" y1="225" x2="600" y2="225" stroke="#dc2626" stroke-width="6"/>
    <text x="320" y="212" font-family="'Arial Black', Impact, sans-serif" font-size="44" font-weight="900" fill="#dc2626" text-anchor="middle" letter-spacing="12">
      CANCELLED
    </text>
    <text x="320" y="245" font-family="'Segoe UI', sans-serif" font-size="12" font-weight="bold" fill="#991b1b" text-anchor="middle">
      ONLY FOR SEBI CLIENT ONBOARDING VERIFICATION
    </text>
  </g>

  <!-- Cheque MICR Strip at Bottom -->
  <rect x="15" y="320" width="610" height="55" fill="#f8fafc" stroke="#cbd5e1" stroke-width="1"/>
  <text x="320" y="352" font-family="'Courier New', monospace" font-size="16" font-weight="bold" fill="#0f172a" text-anchor="middle" letter-spacing="4">
    ⑈104821⑈  560240019⑆  002819⑈  31
  </text>
</svg>
    `.trim();
    return svgToDataUrl(svg);
  }

  // Address Proof (Utility / Electricity / Bank Statement)
  const safeAddressProof = escapeXml(address || 'Flat 304, Emerald Heights, Commercial Road, Kurnool - 518002');
  const svg = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 400" width="640" height="400">
  <defs>
    <filter id="shadowBill" x="-5%" y="-5%" width="110%" height="110%">
      <feDropShadow dx="2" dy="4" stdDeviation="4" flood-opacity="0.2"/>
    </filter>
  </defs>

  <rect x="15" y="15" width="610" height="370" rx="12" fill="#ffffff" stroke="#cbd5e1" stroke-width="2" filter="url(#shadowBill)"/>

  <!-- Bill Header -->
  <rect x="15" y="15" width="610" height="60" rx="12" fill="#1e293b"/>
  <text x="35" y="44" font-family="'Segoe UI', Roboto, sans-serif" font-size="16" font-weight="bold" fill="#ffffff">STATE ELECTRICITY DISTRIBUTION CO. LTD.</text>
  <text x="35" y="62" font-family="'Segoe UI', Roboto, sans-serif" font-size="11" fill="#94a3b8">OFFICIAL UTILITY BILL  •  RESIDENTIAL CONSUMER STATEMENT</text>

  <!-- Consumer Block -->
  <rect x="35" y="95" width="340" height="140" rx="8" fill="#f8fafc" stroke="#e2e8f0" stroke-width="1"/>
  <text x="50" y="120" font-family="'Segoe UI', sans-serif" font-size="11" font-weight="bold" fill="#64748b">CONSUMER NAME:</text>
  <text x="50" y="140" font-family="'Segoe UI', sans-serif" font-size="16" font-weight="bold" fill="#0f172a">${safeName}</text>
  
  <text x="50" y="165" font-family="'Segoe UI', sans-serif" font-size="11" font-weight="bold" fill="#64748b">PREMISES ADDRESS:</text>
  <text x="50" y="183" font-family="'Segoe UI', sans-serif" font-size="11" fill="#334155">${safeAddressProof}</text>
  
  <text x="50" y="215" font-family="'Segoe UI', sans-serif" font-size="11" font-weight="bold" fill="#64748b">CONSUMER NO: <tspan font-family="'Courier New', monospace" font-size="13" font-weight="bold" fill="#0f172a">${safeNum}</tspan></text>

  <!-- Bill Stats -->
  <rect x="390" y="95" width="215" height="140" rx="8" fill="#f8fafc" stroke="#e2e8f0" stroke-width="1"/>
  <text x="405" y="120" font-family="'Segoe UI', sans-serif" font-size="11" font-weight="bold" fill="#64748b">BILL ISSUE DATE:</text>
  <text x="405" y="138" font-family="'Courier New', monospace" font-size="13" font-weight="bold" fill="#0f172a">10-SEP-2026</text>

  <text x="405" y="165" font-family="'Segoe UI', sans-serif" font-size="11" font-weight="bold" fill="#64748b">DUE DATE:</text>
  <text x="405" y="183" font-family="'Courier New', monospace" font-size="13" font-weight="bold" fill="#0f172a">25-SEP-2026</text>

  <text x="405" y="210" font-family="'Segoe UI', sans-serif" font-size="11" font-weight="bold" fill="#64748b">NET PAYABLE: <tspan font-family="'Courier New', monospace" font-size="14" font-weight="bold" fill="#16a34a">₹ 2,480.00</tspan></text>

  <!-- Official Seal -->
  <circle cx="100" cy="300" r="42" fill="none" stroke="#2563eb" stroke-width="2.5" stroke-dasharray="5 2"/>
  <circle cx="100" cy="300" r="34" fill="none" stroke="#2563eb" stroke-width="1"/>
  <text x="100" y="296" font-family="'Segoe UI', sans-serif" font-size="8" font-weight="bold" fill="#2563eb" text-anchor="middle">UTILITY BOARD</text>
  <text x="100" y="308" font-family="'Segoe UI', sans-serif" font-size="10" font-weight="bold" fill="#2563eb" text-anchor="middle">PAID &amp; VERIFIED</text>

  <!-- Compliance Note -->
  <rect x="180" y="270" width="425" height="65" rx="6" fill="#f0fdf4" stroke="#86efac" stroke-width="1"/>
  <text x="195" y="295" font-family="'Segoe UI', sans-serif" font-size="11" font-weight="bold" fill="#15803d">
    SEBI PMLA PROOF OF ADDRESS VERIFICATION
  </text>
  <text x="195" y="315" font-family="'Segoe UI', sans-serif" font-size="10" fill="#334155">
    Bill date within 90-day validity window. Name and address match CRM lead dossier.
  </text>
</svg>
  `.trim();
  return svgToDataUrl(svg);
}
