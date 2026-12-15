import { db, doc, getDoc, setDoc } from '../firebase-config.js?v=20261215a';
import { state } from '../state.js?v=20261215a';
import { escapeHtml, applySubjectTheme } from '../ui.js?v=20261215a';

let adminFcState = {};
let activeFcTopic = null;
let isFcLoaded = false;
let lastCourseFcSelection = null;
const fcLoadedListeners = [];

export function isAdminFlashcardsLoaded() {
    return isFcLoaded;
}

export function getGlobalFlashcardsData() {
    return adminFcState;
}

export function onFlashcardsLoaded(cb) {
    if (typeof cb !== 'function') return;
    fcLoadedListeners.push(cb);
    if (isFcLoaded) cb(adminFcState);
}

function notifyFcListeners() {
    fcLoadedListeners.forEach(cb => {
        try { cb(adminFcState); } catch (e) { console.error(e); }
    });
}

export function renderCourseFcCheckboxes(selectedStr = '*') {
    lastCourseFcSelection = selectedStr;
    const container = document.getElementById('admin-course-fc-checkboxes');
    if (!container) return;

    if (!isFcLoaded) {
        container.innerHTML = '<span style="color: var(--text-muted); font-size: 0.9rem;">Загрузка тем...</span>';
        return;
    }

    if (Object.keys(adminFcState).length === 0) {
        container.innerHTML = '<span style="color: var(--text-muted); font-size: 0.9rem;">Глобальная база пуста. Сначала создайте темы в Базе карточек.</span>';
        return;
    }

    const isAll = (selectedStr.trim() === '*');
    const selectedArr = selectedStr.split(',').map(s => s.trim().toLowerCase()).filter(Boolean);

    let html = `<label class="option-label" style="margin-bottom: 8px; background: rgba(255,255,255,0.05); padding: 8px; border-radius: 4px; display: flex; align-items: center;"><input type="checkbox" id="fc-check-all" value="*" ${isAll ? 'checked' : ''}><span style="font-weight: bold; margin-left: 8px;">Доступ ко всем темам (*)</span></label>`;

    Object.keys(adminFcState).forEach(key => {
        const topic = adminFcState[key];
        const title = topic.title;
        const subj = topic.subject === 'math' ? 'math' : 'physics';
        const subjTag = subj === 'math'
            ? '<span class="tag green" style="padding: 2px 6px; font-size: 0.7rem; margin-left: 8px;">М</span>'
            : '<span class="tag blue" style="padding: 2px 6px; font-size: 0.7rem; margin-left: 8px;">Ф</span>';
        const isChecked = isAll || selectedArr.includes(key.toLowerCase());
        html += `<label class="option-label fc-topic-checkbox-label" style="margin-bottom: 4px; opacity: ${isAll ? '0.5' : '1'}; pointer-events: ${isAll ? 'none' : 'auto'}; display: flex; align-items: center;"><input type="checkbox" class="fc-topic-checkbox" value="${escapeHtml(key)}" ${isChecked ? 'checked' : ''} style="margin-right: 12px;">${escapeHtml(title)}${subjTag} <code style="margin-left: 8px; font-size: 0.8rem; color: var(--text-muted);">(${escapeHtml(key)})</code></label>`;
    });

    container.innerHTML = html;

    const checkAllBtn = document.getElementById('fc-check-all');
    const otherChecks = document.querySelectorAll('.fc-topic-checkbox-label');
    if (checkAllBtn) {
        checkAllBtn.addEventListener('change', (e) => {
            const checked = e.target.checked;
            otherChecks.forEach(lbl => {
                lbl.style.opacity = checked ? '0.5' : '1';
                lbl.style.pointerEvents = checked ? 'none' : 'auto';
                lbl.querySelector('input').checked = checked;
            });
            state.hasUnsavedAdminChanges = true;
        });
    }
    container.querySelectorAll('.fc-topic-checkbox').forEach(cb => {
        cb.addEventListener('change', () => { state.hasUnsavedAdminChanges = true; });
    });
}

export function setupAdminFlashcards() {
    const topicsListEl = document.getElementById('admin-fc-topics-list');
    const cardsListEl = document.getElementById('admin-fc-cards-list');

    async function loadGlobalFlashcardsAdmin() {
        try {
            const docSnap = await getDoc(doc(db, 'courses', '_global_flashcards_'));
            adminFcState = docSnap.exists() ? JSON.parse(docSnap.data().json_data || '{}') : {};
        } catch (e) {
            adminFcState = {};
        } finally {
            isFcLoaded = true;
        }
        renderFcTopics();
        if (lastCourseFcSelection !== null) {
            renderCourseFcCheckboxes(lastCourseFcSelection);
        }
        notifyFcListeners();
    }

    function updateFcFilterCounts() {
        const allKeys = Object.keys(adminFcState);
        let physCount = 0;
        let mathCount = 0;
        allKeys.forEach(k => {
            if (adminFcState[k]?.subject === 'math') mathCount++;
            else physCount++;
        });
        document.querySelectorAll('#admin-section-flashcards .fc-filter-btn').forEach(btn => {
            const f = btn.dataset.filter;
            if (f === 'all') btn.textContent = `Все (${allKeys.length})`;
            else if (f === 'physics') btn.textContent = `Физика (${physCount})`;
            else if (f === 'math') btn.textContent = `Математика (${mathCount})`;
        });
    }

    function renderFcTopics() {
        updateFcFilterCounts();
        topicsListEl.innerHTML = '';
        const filter = state.adminFcFilter || 'all';
        const searchQuery = (document.getElementById('admin-fc-topic-search')?.value || '').trim().toLowerCase();
        const keys = Object.keys(adminFcState).filter(key => {
            const topic = adminFcState[key];
            const topicSubj = topic?.subject === 'math' ? 'math' : 'physics';
            if (filter !== 'all' && topicSubj !== filter) return false;
            if (searchQuery) {
                const hay = `${topic?.title || ''} ${key}`.toLowerCase();
                if (!hay.includes(searchQuery)) return false;
            }
            return true;
        });
        if (keys.length === 0) {
            topicsListEl.innerHTML = '<div class="placeholder-text">Нет тем по текущему фильтру</div>';
            return;
        }
        keys.forEach(key => {
            const topic = adminFcState[key];
            const topicSubj = topic.subject === 'math' ? 'math' : 'physics';
            const subjColor = topicSubj === 'math' ? '#4CAF50' : '#2196F3';
            const badge = topicSubj === 'math'
                ? '<span class="tag green" style="padding: 1px 6px; font-size: 0.7rem; margin-left: 6px;">Матем</span>'
                : '<span class="tag blue" style="padding: 1px 6px; font-size: 0.7rem; margin-left: 6px;">Физика</span>';
            const isActive = activeFcTopic === key;
            const div = document.createElement('div');
            div.style.cssText = `padding: 12px 16px; border-bottom: 1px solid var(--border); cursor: pointer; display: flex; justify-content: space-between; align-items: center; transition: background 0.2s; background: ${isActive ? 'var(--bg-hover)' : 'transparent'}; border-left: 3px solid ${isActive ? subjColor : 'rgba(255,255,255,0.08)'}`;
            div.innerHTML = `
                <div style="min-width: 0; flex: 1; padding-right: 8px;">
                    <div style="font-weight: 500; color: var(--text-main); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escapeHtml(topic.title)}${badge}</div>
                    <div style="font-size: 0.78rem; color: var(--text-muted); margin-top: 2px;">ID: ${escapeHtml(key)} • Карточек: ${topic.cards ? topic.cards.length : 0}</div>
                </div>
                <button class="btn-secondary del-topic-btn" data-key="${escapeHtml(key)}" style="padding: 4px; color: var(--error); border: none; flex-shrink: 0;" title="Удалить тему"><i data-lucide="trash-2" style="width: 16px;"></i></button>
            `;
            div.onclick = (e) => {
                if (e.target.closest('.del-topic-btn')) return;
                activeFcTopic = key;
                const cardSearch = document.getElementById('admin-fc-card-search');
                if (cardSearch) cardSearch.value = '';
                renderFcTopics();
                renderFcCards();
            };

            div.querySelector('.del-topic-btn').onclick = (e) => {
                const btn = e.target.closest('.del-topic-btn');
                if (btn.dataset.confirm === 'true') {
                    delete adminFcState[key];
                    if (activeFcTopic === key) activeFcTopic = null;
                    state.hasUnsavedAdminChanges = true;
                    renderFcTopics();
                    renderFcCards();
                } else {
                    btn.dataset.confirm = 'true';
                    const oldHtml = btn.innerHTML;
                    btn.innerHTML = '<span style="font-size: 0.75rem; font-weight: 600; padding: 0 4px;">Точно?</span>';
                    btn.style.backgroundColor = 'var(--error)';
                    btn.style.color = '#fff';
                    setTimeout(() => {
                        btn.dataset.confirm = 'false';
                        btn.innerHTML = oldHtml;
                        btn.style.backgroundColor = '';
                        btn.style.color = 'var(--error)';
                        if (window.lucide) window.lucide.createIcons({ root: btn });
                    }, 3000);
                }
            };
            topicsListEl.appendChild(div);
        });
        if (window.lucide) window.lucide.createIcons({ root: topicsListEl });
    }

    function renderFcCards() {
        cardsListEl.innerHTML = '';
        const titleEl = document.getElementById('admin-fc-current-topic-title');
        const titleInput = document.getElementById('admin-fc-edit-topic-title');
        const subjSelect = document.getElementById('admin-fc-edit-topic-subject');
        const countEl = document.getElementById('admin-fc-cards-count');
        const exportBtn = document.getElementById('admin-fc-export-json');
        const cardSearchBar = document.getElementById('admin-fc-card-search-bar');
        const cardSearchInput = document.getElementById('admin-fc-card-search');

        if (!activeFcTopic || !adminFcState[activeFcTopic]) {
            titleEl.style.display = 'block';
            titleEl.textContent = 'Выберите тему';
            if (titleInput) titleInput.style.display = 'none';
            if (subjSelect) subjSelect.style.display = 'none';
            if (countEl) countEl.style.display = 'none';
            if (exportBtn) exportBtn.style.display = 'none';
            if (cardSearchBar) cardSearchBar.style.display = 'none';
            document.getElementById('admin-fc-add-card').style.display = 'none';
            document.getElementById('admin-fc-import-json').style.display = 'none';
            cardsListEl.innerHTML = '<div class="placeholder-text">Выберите тему слева, чтобы увидеть или добавить карточки</div>';
            return;
        }

        const topic = adminFcState[activeFcTopic];
        const allCards = topic.cards || [];
        titleEl.style.display = 'none';
        if (titleInput) {
            titleInput.style.display = 'inline-block';
            titleInput.value = topic.title || '';
            titleInput.oninput = (e) => {
                topic.title = e.target.value;
                state.hasUnsavedAdminChanges = true;
                renderFcTopics();
            };
        }
        if (subjSelect) {
            subjSelect.style.display = 'inline-block';
            subjSelect.value = topic.subject === 'math' ? 'math' : 'physics';
            subjSelect.onchange = (e) => {
                topic.subject = e.target.value === 'math' ? 'math' : 'physics';
                state.hasUnsavedAdminChanges = true;
                renderFcTopics();
            };
        }
        if (countEl) {
            countEl.style.display = 'inline';
            countEl.textContent = `Карточек: ${allCards.length}`;
        }
        if (exportBtn) exportBtn.style.display = 'inline-flex';
        if (cardSearchBar) cardSearchBar.style.display = allCards.length > 0 ? 'block' : 'none';
        document.getElementById('admin-fc-add-card').style.display = 'inline-flex';
        document.getElementById('admin-fc-import-json').style.display = 'inline-flex';

        if (allCards.length === 0) {
            cardsListEl.innerHTML = '<div class="placeholder-text">В этой теме пока нет карточек. Нажмите «+ Карточка» или «Импорт JSON».</div>';
            return;
        }

        const cardQuery = (cardSearchInput?.value || '').trim().toLowerCase();
        const indexedCards = allCards
            .map((card, index) => ({ card, index }))
            .filter(({ card }) => {
                if (!cardQuery) return true;
                return `${card.q || ''} ${card.a || ''}`.toLowerCase().includes(cardQuery);
            });

        if (indexedCards.length === 0) {
            cardsListEl.innerHTML = '<div class="placeholder-text">Карточки по запросу не найдены.</div>';
            return;
        }

        indexedCards.forEach(({ card, index }) => {
            const cardDiv = document.createElement('div');
            cardDiv.style.cssText = 'background: var(--bg-main); border: 1px solid var(--border); border-radius: 8px; padding: 14px; position: relative;';
            cardDiv.innerHTML = `
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px;">
                    <span style="font-weight: 600; color: var(--accent); font-size: 0.86rem;">Карточка #${index + 1}</span>
                    <button class="btn-secondary del-card-btn" data-index="${index}" style="padding: 3px 9px; font-size: 0.78rem; color: var(--error); border-color: var(--border);">Удалить</button>
                </div>
                <div class="fc-card-qa-grid">
                    <div class="form-group" style="margin-bottom: 0;">
                        <label style="font-size: 0.8rem;">Вопрос (лицевая)</label>
                        <textarea class="form-input fc-q-input" rows="2" style="resize: vertical; font-family: monospace; font-size: 0.88rem;"></textarea>
                    </div>
                    <div class="form-group" style="margin-bottom: 0;">
                        <label style="font-size: 0.8rem;">Ответ (обратная)</label>
                        <textarea class="form-input fc-a-input" rows="2" style="resize: vertical; font-family: monospace; font-size: 0.88rem;"></textarea>
                    </div>
                </div>
            `;

            const qInput = cardDiv.querySelector('.fc-q-input');
            const aInput = cardDiv.querySelector('.fc-a-input');
            qInput.value = card.q || '';
            aInput.value = card.a || '';

            qInput.oninput = (e) => { topic.cards[index].q = e.target.value; state.hasUnsavedAdminChanges = true; };
            aInput.oninput = (e) => { topic.cards[index].a = e.target.value; state.hasUnsavedAdminChanges = true; };

            const delBtn = cardDiv.querySelector('.del-card-btn');
            delBtn.onclick = () => {
                if (delBtn.dataset.confirm === 'true') {
                    topic.cards.splice(index, 1);
                    state.hasUnsavedAdminChanges = true;
                    renderFcCards();
                    renderFcTopics();
                } else {
                    delBtn.dataset.confirm = 'true';
                    delBtn.textContent = 'Точно?';
                    delBtn.style.backgroundColor = 'var(--error)';
                    delBtn.style.color = '#fff';
                    delBtn.style.borderColor = 'var(--error)';
                    setTimeout(() => {
                        if (delBtn && delBtn.isConnected) {
                            delBtn.dataset.confirm = 'false';
                            delBtn.textContent = 'Удалить';
                            delBtn.style.backgroundColor = '';
                            delBtn.style.color = 'var(--error)';
                            delBtn.style.borderColor = 'var(--border)';
                        }
                    }, 3000);
                }
            };
            cardsListEl.appendChild(cardDiv);
        });
    }

    document.querySelectorAll('#admin-section-flashcards .fc-filter-btn').forEach(btn => {
        btn.onclick = () => {
            document.querySelectorAll('#admin-section-flashcards .fc-filter-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            state.adminFcFilter = btn.dataset.filter || 'all';
            applySubjectTheme(state.adminFcFilter === 'math' ? 'math' : 'physics');
            renderFcTopics();
        };
    });

    const fcSearchInput = document.getElementById('admin-fc-topic-search');
    if (fcSearchInput) {
        fcSearchInput.addEventListener('input', () => renderFcTopics());
    }

    const fcCardSearchInput = document.getElementById('admin-fc-card-search');
    if (fcCardSearchInput) {
        fcCardSearchInput.addEventListener('input', () => renderFcCards());
    }

    const fcExportBtn = document.getElementById('admin-fc-export-json');
    if (fcExportBtn) {
        fcExportBtn.onclick = async () => {
            if (!activeFcTopic || !adminFcState[activeFcTopic]) return;
            const jsonStr = JSON.stringify(adminFcState[activeFcTopic].cards || [], null, 2);
            try {
                await navigator.clipboard.writeText(jsonStr);
            } catch (err) {
                const ta = document.createElement('textarea');
                ta.value = jsonStr;
                document.body.appendChild(ta);
                ta.select();
                document.execCommand('copy');
                document.body.removeChild(ta);
            }
            const oldHtml = fcExportBtn.innerHTML;
            fcExportBtn.innerHTML = '<i data-lucide="check" style="width: 14px; height: 14px; color: var(--accent);"></i> Скопировано';
            if (window.lucide) window.lucide.createIcons({ root: fcExportBtn });
            setTimeout(() => {
                fcExportBtn.innerHTML = oldHtml;
                if (window.lucide) window.lucide.createIcons({ root: fcExportBtn });
            }, 2000);
        };
    }

    ['fc-import-modal', 'fc-topic-create-modal'].forEach(modalId => {
        const modal = document.getElementById(modalId);
        if (modal) {
            modal.addEventListener('click', (e) => {
                if (e.target === modal) modal.classList.remove('active');
            });
        }
    });
    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        ['fc-import-modal', 'fc-topic-create-modal'].forEach(modalId => {
            const modal = document.getElementById(modalId);
            if (modal && modal.classList.contains('active')) modal.classList.remove('active');
        });
    });

    document.getElementById('admin-fc-add-topic').onclick = () => {
        document.getElementById('new-fc-topic-id').value = '';
        document.getElementById('new-fc-topic-title').value = '';
        document.getElementById('new-fc-topic-subject').value = state.adminFcFilter === 'math' ? 'math' : 'physics';
        document.getElementById('fc-topic-error').textContent = '';
        document.getElementById('fc-topic-create-modal').classList.add('active');
        document.getElementById('new-fc-topic-id').focus();
    };

    document.getElementById('confirm-create-fc-topic').onclick = () => {
        const key = document.getElementById('new-fc-topic-id').value.trim();
        const title = document.getElementById('new-fc-topic-title').value.trim();
        const subject = document.getElementById('new-fc-topic-subject').value === 'math' ? 'math' : 'physics';
        const err = document.getElementById('fc-topic-error');

        if (!key || !title) { err.textContent = 'Заполните оба поля'; return; }
        const cleanKey = key.toLowerCase().replace(/[^a-z0-9_]/g, '');
        if (!cleanKey) { err.textContent = 'Недопустимый ID. Только латинские буквы и цифры.'; return; }
        if (adminFcState[cleanKey]) { err.textContent = 'Тема с таким ID уже существует!'; return; }

        adminFcState[cleanKey] = { title: title, subject: subject, cards: [] };
        activeFcTopic = cleanKey;
        state.hasUnsavedAdminChanges = true;
        renderFcTopics();
        renderFcCards();
        document.getElementById('fc-topic-create-modal').classList.remove('active');
    };

    document.getElementById('admin-fc-add-card').onclick = () => {
        if (!activeFcTopic) return;
        if (!adminFcState[activeFcTopic].cards) adminFcState[activeFcTopic].cards = [];
        adminFcState[activeFcTopic].cards.push({ q: "", a: "" });
        const cardSearch = document.getElementById('admin-fc-card-search');
        if (cardSearch) cardSearch.value = '';
        state.hasUnsavedAdminChanges = true;
        renderFcCards();
        renderFcTopics();
        setTimeout(() => {
            cardsListEl.scrollTop = cardsListEl.scrollHeight;
            const lastQ = cardsListEl.querySelector('.fc-q-input:last-of-type');
            const allQ = cardsListEl.querySelectorAll('.fc-q-input');
            const target = allQ.length > 0 ? allQ[allQ.length - 1] : lastQ;
            if (target) target.focus();
        }, 50);
    };

    document.getElementById('admin-fc-import-json').onclick = () => {
        if (!activeFcTopic) return;
        document.getElementById('fc-import-textarea').value = '';
        document.getElementById('fc-import-status').textContent = '';
        document.getElementById('fc-import-modal').classList.add('active');
    };

    document.getElementById('confirm-fc-import').onclick = () => {
        const status = document.getElementById('fc-import-status');
        status.textContent = '';
        try {
            const val = document.getElementById('fc-import-textarea').value.trim();
            if (!val) { status.textContent = "Вставьте JSON код"; return; }
            const parsed = JSON.parse(val);
            if (!Array.isArray(parsed)) throw new Error("Код должен быть массивом [...]");

            let addedCount = 0;
            parsed.forEach(item => {
                if (item.q !== undefined && item.a !== undefined) {
                    if (!adminFcState[activeFcTopic].cards) adminFcState[activeFcTopic].cards = [];
                    adminFcState[activeFcTopic].cards.push({ q: item.q, a: item.a });
                    addedCount++;
                }
            });

            if (addedCount === 0) { status.textContent = "Не найдено пар 'q' и 'a'."; return; }
            document.getElementById('admin-fc-status').textContent = `Импортировано ${addedCount} карточек!`;
            document.getElementById('admin-fc-status').style.color = "var(--success)";
            setTimeout(() => {
                document.getElementById('admin-fc-status').textContent = "";
                document.getElementById('admin-fc-status').style.color = "";
            }, 4000);

            document.getElementById('fc-import-modal').classList.remove('active');
            state.hasUnsavedAdminChanges = true;
            renderFcCards();
            renderFcTopics();
            setTimeout(() => { cardsListEl.scrollTop = cardsListEl.scrollHeight; }, 50);
        } catch (e) {
            status.textContent = "Ошибка: " + e.message;
        }
    };

    document.getElementById('admin-fc-save-db').onclick = async () => {
        const btn = document.getElementById('admin-fc-save-db');
        btn.disabled = true;
        btn.innerHTML = '<i data-lucide="loader" style="width: 16px;"></i> Сохранение...';
        if (window.lucide) window.lucide.createIcons({ root: btn });

        try {
            await setDoc(doc(db, 'courses', '_global_flashcards_'), { json_data: JSON.stringify(adminFcState, null, 4) }, { merge: true });
            document.getElementById('admin-fc-status').textContent = "Успешно сохранено!";
            document.getElementById('admin-fc-status').style.color = "var(--accent)";
            state.hasUnsavedAdminChanges = false;
            if (lastCourseFcSelection !== null) {
                renderCourseFcCheckboxes(lastCourseFcSelection);
            }
            notifyFcListeners();
            setTimeout(() => { document.getElementById('admin-fc-status').textContent = ""; }, 3000);
        } catch (e) {
            document.getElementById('admin-fc-status').textContent = "Ошибка: " + e.message;
            document.getElementById('admin-fc-status').style.color = "var(--error)";
        } finally {
            btn.disabled = false;
            btn.innerHTML = '<i data-lucide="save" style="width: 16px;"></i> Сохранить базу';
            if (window.lucide) window.lucide.createIcons({ root: btn });
        }
    };

    loadGlobalFlashcardsAdmin();
}
