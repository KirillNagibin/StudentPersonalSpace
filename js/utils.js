import { escapeHtml } from './ui.js?v=20261215b';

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
    onRemove = null
}) {
    const row = document.createElement('div');
    row.className = rowClass;
    row.innerHTML = `<div class="form-group" style="margin-bottom: 0;"><input type="text" class="form-input ${titleCls}" placeholder="${escapeHtml(titlePlaceholder)}"></div>
                     <div class="form-group" style="margin-bottom: 0;"><input type="text" class="form-input ${urlCls}" placeholder="${escapeHtml(urlPlaceholder)}"></div>
                     <button type="button" class="btn-secondary remove-link-btn" style="padding: 12px; color: var(--error); border-color: #333;" title="удалить">✕</button>`;
    row.querySelector('.' + titleCls).value = titleVal || '';
    row.querySelector('.' + urlCls).value = urlVal || '';
    row.querySelector('.remove-link-btn').onclick = (e) => {
        e.preventDefault();
        row.remove();
        if (onRemove) onRemove();
    };
    container.appendChild(row);
    return row;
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
