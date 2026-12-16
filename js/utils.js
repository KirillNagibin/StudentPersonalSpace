import { escapeHtml } from './ui.js?v=20261216a';

export function getInitials(name, fallback = 'УЧ') {
    const clean = (name || '').trim();
    if (!clean) return fallback;
    const parts = clean.split(/\s+/);
    if (parts.length > 1) return (parts[0][0] + parts[1][0]).toUpperCase();
    return clean.substring(0, 2).toUpperCase();
}

export async function copyToClipboardWithFeedback(text, buttonEl, successHtml, timeoutMs = 2000) {
    if (!text) return;
    try {
        await navigator.clipboard.writeText(text);
    } catch (err) {
        const ta = document.createElement('textarea');
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
    }
    if (!buttonEl) return;
    const oldHtml = buttonEl.innerHTML;
    buttonEl.innerHTML = successHtml;
    if (window.lucide) window.lucide.createIcons({ root: buttonEl });
    setTimeout(() => {
        if (buttonEl.isConnected) {
            buttonEl.innerHTML = oldHtml;
            if (window.lucide) window.lucide.createIcons({ root: buttonEl });
        }
    }, timeoutMs);
}

export function bindTwoStepConfirm(btn, onConfirm, options = {}) {
    if (!btn) return;
    const {
        confirmText = 'Точно?',
        confirmHtml = null,
        timeoutMs = 3000,
        restoreBorder = true
    } = options;

    btn.onclick = (e) => {
        e.preventDefault();
        if (btn.dataset.confirm === 'true') {
            btn.dataset.confirm = 'false';
            onConfirm(e, btn);
            return;
        }
        const origHtml = btn.innerHTML;
        const origBg = btn.style.backgroundColor;
        const origColor = btn.style.color;
        const origBorder = btn.style.borderColor;

        btn.dataset.confirm = 'true';
        if (confirmHtml !== null) btn.innerHTML = confirmHtml;
        else btn.textContent = confirmText;
        btn.style.backgroundColor = 'var(--error)';
        btn.style.color = '#fff';
        if (restoreBorder) btn.style.borderColor = 'var(--error)';

        setTimeout(() => {
            if (btn.isConnected && btn.dataset.confirm === 'true') {
                btn.dataset.confirm = 'false';
                btn.innerHTML = origHtml;
                btn.style.backgroundColor = origBg;
                btn.style.color = origColor;
                if (restoreBorder) btn.style.borderColor = origBorder;
                if (window.lucide) window.lucide.createIcons({ root: btn });
            }
        }, timeoutMs);
    };
}

export function formatLinksHtml(urlStr, labelPrefix, options = {}) {
    const {
        muted = false,
        emptyHtml = '<span style="color: var(--text-muted);">—</span>',
        fontSize = ''
    } = options;

    if (!urlStr || !urlStr.trim()) return emptyHtml;
    const urls = urlStr.split(/\s+/).filter(Boolean);
    if (urls.length === 0) return emptyHtml;

    const styles = [];
    if (muted) styles.push('color: var(--text-muted);');
    if (fontSize) styles.push(`font-size: ${fontSize};`);
    const styleAttr = styles.length > 0 ? ` style="${styles.join(' ')}"` : '';

    return urls.map((u, i) => {
        const label = urls.length > 1 ? `${labelPrefix} ${i + 1}` : labelPrefix;
        return `<a href="${escapeHtml(u)}" class="pdf-link"${styleAttr} target="_blank" rel="noopener noreferrer">${escapeHtml(label)}</a>`;
    }).join('<br>');
}

export function createLinkRow(container, {
    rowClass = 'form-row',
    titleCls,
    urlCls,
    titlePlaceholder = 'Название',
    urlPlaceholder = 'URL',
    titleVal = '',
    urlVal = '',
    onRemove = null,
    extraAction = null
}) {
    const row = document.createElement('div');
    row.className = rowClass;
    row.style.alignItems = 'center';
    const extraBtnHtml = extraAction
        ? `<button type="button" class="btn-secondary extra-link-btn" style="padding: 10px 12px; font-size: 0.82rem; white-space: nowrap; border-color: var(--accent); color: var(--accent);" title="${escapeHtml(extraAction.title || extraAction.label)}">${extraAction.icon ? `<i data-lucide="${escapeHtml(extraAction.icon)}" style="width: 14px; height: 14px;"></i> ` : ''}${escapeHtml(extraAction.label)}</button>`
        : '';
    row.innerHTML = `<div class="form-group" style="margin-bottom: 0;"><input type="text" class="form-input ${titleCls}" placeholder="${escapeHtml(titlePlaceholder)}"></div>
                     <div class="form-group" style="margin-bottom: 0;"><input type="text" class="form-input ${urlCls}" placeholder="${escapeHtml(urlPlaceholder)}"></div>
                     <div style="display: flex; gap: 6px; align-items: center; flex-shrink: 0;">
                         <button type="button" class="btn-secondary open-link-btn" style="padding: 10px 11px; color: var(--accent);" title="Открыть ссылку в новой вкладке"><i data-lucide="external-link" style="width: 15px; height: 15px;"></i></button>
                         ${extraBtnHtml}
                         <button type="button" class="btn-secondary remove-link-btn" style="padding: 10px 12px; color: var(--error); border-color: #333;" title="удалить">✕</button>
                     </div>`;
    const titleInput = row.querySelector('.' + titleCls);
    const urlInput = row.querySelector('.' + urlCls);
    titleInput.value = titleVal || '';
    urlInput.value = urlVal || '';

    const openBtn = row.querySelector('.open-link-btn');
    const syncOpenBtn = () => {
        const hasUrl = Boolean(urlInput.value.trim());
        openBtn.disabled = !hasUrl;
        openBtn.style.opacity = hasUrl ? '1' : '0.35';
    };
    syncOpenBtn();
    urlInput.addEventListener('input', syncOpenBtn);
    openBtn.onclick = (e) => {
        e.preventDefault();
        const raw = urlInput.value.trim();
        if (!raw || /^(javascript|data|vbscript):/i.test(raw)) return;
        window.open(raw, '_blank', 'noopener,noreferrer');
    };

    if (extraAction) {
        const extraBtn = row.querySelector('.extra-link-btn');
        if (extraBtn) {
            extraBtn.onclick = (e) => {
                e.preventDefault();
                extraAction.onClick(row, titleInput.value.trim(), urlInput.value.trim());
            };
        }
    }

    row.querySelector('.remove-link-btn').onclick = (e) => {
        e.preventDefault();
        row.remove();
        if (onRemove) onRemove();
    };
    container.appendChild(row);
    if (window.lucide) window.lucide.createIcons({ root: row });
    return row;
}

export function parsePreviewTarget(rawUrl) {
    const url = (rawUrl || '').trim();
    if (!url || /^(javascript|data|vbscript):/i.test(url)) return null;

    const driveMatch = url.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/i)
        || url.match(/drive\.google\.com\/(?:open|uc)\?[^#]*\bid=([a-zA-Z0-9_-]+)/i);
    if (driveMatch) {
        return { kind: 'iframe', src: `https://drive.google.com/file/d/${driveMatch[1]}/preview`, originalUrl: url };
    }

    const gdocMatch = url.match(/docs\.google\.com\/(document|spreadsheets|presentation)\/d\/([a-zA-Z0-9_-]+)/i);
    if (gdocMatch) {
        return { kind: 'iframe', src: `https://docs.google.com/${gdocMatch[1]}/d/${gdocMatch[2]}/preview`, originalUrl: url };
    }

    if (/\.(jpe?g|png|webp|gif|bmp|svg)(\?.*)?$/i.test(url)) {
        return { kind: 'image', src: url, originalUrl: url };
    }

    return { kind: 'iframe', src: url, originalUrl: url };
}

export function renderLiveLinkChips(container, urlStr, { labelPrefix = 'Ссылка', onPreview = null, showOpenAll = true } = {}) {
    if (!container) return;
    const urls = (urlStr || '')
        .split(/\s+/)
        .map(s => s.trim())
        .filter(u => u && !/^(javascript|data|vbscript):/i.test(u));

    container.innerHTML = '';
    if (urls.length === 0) {
        container.style.display = 'none';
        return;
    }

    container.style.display = 'flex';
    urls.forEach((u, idx) => {
        const label = urls.length > 1 ? `${labelPrefix} ${idx + 1}` : labelPrefix;
        const chip = document.createElement('span');
        chip.className = 'link-chip';

        if (onPreview) {
            const previewBtn = document.createElement('button');
            previewBtn.type = 'button';
            previewBtn.className = 'link-chip-main';
            previewBtn.title = `Открыть предпросмотр: ${u}`;
            previewBtn.innerHTML = `<i data-lucide="eye" style="width: 13px; height: 13px;"></i><span>${escapeHtml(label)}</span>`;
            previewBtn.onclick = (e) => {
                e.preventDefault();
                onPreview(urls, idx, labelPrefix);
            };
            chip.appendChild(previewBtn);

            const extLink = document.createElement('a');
            extLink.className = 'link-chip-ext';
            extLink.href = u;
            extLink.target = '_blank';
            extLink.rel = 'noopener noreferrer';
            extLink.title = 'Открыть в новой вкладке';
            extLink.innerHTML = '<i data-lucide="external-link" style="width: 12px; height: 12px;"></i>';
            chip.appendChild(extLink);
        } else {
            const extMain = document.createElement('a');
            extMain.className = 'link-chip-main';
            extMain.href = u;
            extMain.target = '_blank';
            extMain.rel = 'noopener noreferrer';
            extMain.innerHTML = `<span>${escapeHtml(label)}</span><i data-lucide="external-link" style="width: 12px; height: 12px;"></i>`;
            chip.appendChild(extMain);
        }

        container.appendChild(chip);
    });

    if (showOpenAll && urls.length > 1) {
        const openAllBtn = document.createElement('button');
        openAllBtn.type = 'button';
        openAllBtn.className = 'link-chip-openall';
        openAllBtn.textContent = `Открыть все (${urls.length}) ↗`;
        openAllBtn.onclick = (e) => {
            e.preventDefault();
            urls.forEach(u => window.open(u, '_blank', 'noopener,noreferrer'));
        };
        container.appendChild(openAllBtn);
    }

    if (window.lucide) window.lucide.createIcons({ root: container });
}

export function createModalController({
    overlayId,
    tabSelector,
    panelSelector,
    closeBtnId,
    onOpen = null,
    onClose = null,
    ignoreEscapeWhen = null
}) {
    const overlay = document.getElementById(overlayId);
    let activePanel = null;

    const open = (panelName) => {
        if (!overlay || !panelName) return;
        activePanel = panelName;
        overlay.querySelectorAll(tabSelector).forEach(tab => {
            tab.classList.toggle('active', tab.dataset.panel === panelName);
        });
        overlay.querySelectorAll(panelSelector).forEach(panel => {
            panel.classList.toggle('active', panel.dataset.panel === panelName);
        });
        overlay.classList.add('open');
        const body = overlay.querySelector('.student-modal-body');
        if (body) body.scrollTop = 0;
        if (onOpen) onOpen(panelName, overlay);
        if (window.lucide) window.lucide.createIcons({ root: overlay });
    };

    const close = () => {
        if (!overlay || !overlay.classList.contains('open')) {
            activePanel = null;
            return;
        }
        overlay.classList.remove('open');
        activePanel = null;
        if (onClose) onClose(overlay);
    };

    if (overlay) {
        overlay.querySelectorAll(tabSelector).forEach(tab => {
            tab.onclick = (e) => {
                e.preventDefault();
                open(tab.dataset.panel);
            };
        });
        overlay.addEventListener('click', (e) => {
            if (e.target === overlay) close();
        });
    }

    const closeBtn = closeBtnId ? document.getElementById(closeBtnId) : null;
    if (closeBtn) {
        closeBtn.onclick = (e) => {
            e.preventDefault();
            close();
        };
    }

    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        if (ignoreEscapeWhen && ignoreEscapeWhen()) return;
        if (overlay && overlay.classList.contains('open')) close();
    });

    return {
        open,
        close,
        getActivePanel: () => activePanel,
        isOpen: () => Boolean(overlay && overlay.classList.contains('open'))
    };
}
