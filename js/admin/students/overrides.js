import { db, doc, setDoc, deleteField } from '../../firebase-config.js?v=20261216a';
import { state } from '../../state.js?v=20261216a';
import { hasTestScore, escapeHtml } from '../../ui.js?v=20261216a';
import { formatLinksHtml, bindTwoStepConfirm, renderLiveLinkChips } from '../../utils.js?v=20261216a';
import { getGlobalFlashcardsData, isAdminFlashcardsLoaded, onFlashcardsLoaded } from '../flashcards.js?v=20261216a';
import {
    studentAdmin,
    getEffectiveTestsList,
    getEffectiveCheckpointsList,
    getEffectiveAllowedFc
} from './store.js?v=20261216a';

export function syncActiveCheckpointInputsToState() {
    document.querySelectorAll('.cp-result-row').forEach(row => {
        const id = row.querySelector('.cp-id').value;
        const url = row.querySelector('.cp-solurl').value.trim();
        const feedback = row.querySelector('.cp-feedback').value.trim();
        const prev = studentAdmin.archive.checkpoints_results[id];
        const prevUrl = prev?.student_hw_url || '';
        const prevFb = prev?.feedback || '';
        if (url !== prevUrl || feedback !== prevFb) {
            studentAdmin.archive.dirtyCheckpoints.add(id);
            if (url || feedback) {
                studentAdmin.archive.checkpoints_results[id] = { student_hw_url: url, feedback };
            } else {
                delete studentAdmin.archive.checkpoints_results[id];
            }
        }
    });
}

export function syncPersonalTestsFromDom() {
    if (!studentAdmin.overrides.usePersonalTests) return;
    const container = document.getElementById('admin-student-tests-container');
    if (!container) return;
    const rows = container.querySelectorAll('.student-pers-test-row');
    if (rows.length === 0) return;
    const list = [];
    rows.forEach(row => {
        list.push({
            id: row.querySelector('.st-test-id').value,
            title: row.querySelector('.st-test-title').value.trim(),
            limit: row.querySelector('.st-test-limit').value.trim(),
            questions: row.querySelector('.st-test-questions').value.trim(),
            url: row.querySelector('.st-test-url').value.trim(),
            status: row.querySelector('.st-test-status').value
        });
    });
    studentAdmin.overrides.tests = list;
}

export function syncPersonalCheckpointsFromDom() {
    if (!studentAdmin.overrides.usePersonalCheckpoints) return;
    const container = document.getElementById('admin-student-pers-cp-container');
    if (!container) return;
    const rows = container.querySelectorAll('.student-pers-cp-row');
    const list = [];
    rows.forEach(row => {
        list.push({
            id: row.querySelector('.st-cp-id').value,
            title: row.querySelector('.st-cp-title').value.trim(),
            hw_url: row.querySelector('.st-cp-url').value.trim(),
            status: row.querySelector('.st-cp-status').value
        });
    });
    studentAdmin.overrides.checkpoints = list;
}

function bindTestResetButton(btn) {
    bindTwoStepConfirm(btn, async () => {
        btn.textContent = '...';
        try {
            await setDoc(doc(db, 'students_progress', state.selectedStudentUid), {
                [state.adminCurrentSubject]: {
                    tests_results: { [btn.dataset.testid]: deleteField() }
                }
            }, { merge: true });
            delete studentAdmin.latestTestsResults[btn.dataset.testid];
            studentAdmin.hooks.updateCockpitSummaries();
            btn.parentElement.innerHTML = '<span style="color: var(--text-muted); font-size: 0.9rem;">Сброшено.</span>';
        } catch (err) {
            console.error(err);
        }
    });
}

export function renderStudentTestsPanel() {
    const container = document.getElementById('admin-student-tests-container');
    const banner = document.getElementById('student-tests-mode-banner');
    const inheritBtn = document.getElementById('btn-student-inherit-tests');
    if (!container) return;

    const isPers = studentAdmin.overrides.usePersonalTests;
    if (inheritBtn) inheritBtn.style.display = isPers ? 'inline-flex' : 'none';
    if (banner) {
        banner.classList.toggle('is-personal', isPers);
        banner.style.display = isPers ? 'none' : 'flex';
    }

    container.innerHTML = '';
    const list = getEffectiveTestsList();

    if (isPers) {
        if (list.length === 0) {
            container.innerHTML = '<span style="color: var(--text-muted);">Индивидуальный список тестов пуст. Нажмите «+ Добавить тест».</span>';
            return;
        }
        list.forEach((test, idx) => {
            const score = studentAdmin.latestTestsResults[test.id];
            const hasScore = hasTestScore(score);
            const displayScore = hasScore ? score : 'Нет результата';
            const row = document.createElement('div');
            row.className = 'student-pers-test-row card';
            row.style.cssText = 'margin-bottom: 0; padding: 16px; background: var(--bg-main);';
            const resetBtnHtml = hasScore
                ? `<button type="button" class="btn-secondary admin-reset-test-btn" data-testid="${escapeHtml(test.id)}" style="padding: 4px 10px; font-size: 0.8rem; border-color: var(--error); color: var(--error); margin-left: 10px;">Сбросить</button>`
                : '';
            row.innerHTML = `
                <input type="hidden" class="st-test-id">
                <div class="form-row" style="margin-bottom: 10px;">
                    <div class="form-group" style="margin-bottom: 0; flex: 2;"><input type="text" class="form-input st-test-title" placeholder="Название теста"></div>
                    <div class="form-group" style="margin-bottom: 0; flex: 1;"><input type="text" class="form-input st-test-limit" placeholder="Лимит (40 мин)"></div>
                    <div class="form-group" style="margin-bottom: 0; flex: 1;"><input type="text" class="form-input st-test-questions" placeholder="Вопросы (10 шт)"></div>
                </div>
                <div class="form-row" style="align-items: center;">
                    <div class="form-group" style="margin-bottom: 0; flex: 2;"><input type="text" class="form-input st-test-url" placeholder="URL теста"></div>
                    <div class="form-group" style="margin-bottom: 0; flex: 1;">
                        <select class="form-select st-test-status">
                            <option value="future">В перспективе</option>
                            <option value="active">Активно</option>
                            <option value="past">Завершено</option>
                        </select>
                    </div>
                    <div style="display: flex; align-items: center; gap: 6px;">
                        <span style="font-size: 0.88rem; font-weight: 600; color: ${hasScore ? 'var(--accent)' : 'var(--text-muted)'}; white-space: nowrap;">Балл: ${escapeHtml(displayScore)}</span>
                        ${resetBtnHtml}
                    </div>
                    <button type="button" class="btn-secondary st-open-test-btn" style="padding: 10px 11px; color: var(--accent);" title="Открыть тест в новой вкладке"><i data-lucide="external-link" style="width: 15px; height: 15px;"></i></button>
                    <button type="button" class="btn-secondary st-del-test-btn" style="padding: 10px 12px; color: var(--error); border-color: var(--border);" title="Удалить тест">✕</button>
                </div>
            `;
            row.querySelector('.st-test-id').value = test.id;
            row.querySelector('.st-test-title').value = test.title || '';
            row.querySelector('.st-test-limit').value = test.limit || test.details || '';
            row.querySelector('.st-test-questions').value = test.questions || '';
            const testUrlInput = row.querySelector('.st-test-url');
            testUrlInput.value = test.url || '';
            row.querySelector('.st-test-status').value = test.status || 'active';

            const openTestBtn = row.querySelector('.st-open-test-btn');
            const syncOpenTestBtn = () => {
                const hasUrl = Boolean(testUrlInput.value.trim());
                openTestBtn.disabled = !hasUrl;
                openTestBtn.style.opacity = hasUrl ? '1' : '0.35';
            };
            syncOpenTestBtn();
            testUrlInput.addEventListener('input', syncOpenTestBtn);
            openTestBtn.onclick = (e) => {
                e.preventDefault();
                const raw = testUrlInput.value.trim();
                if (raw && !/^(javascript|data|vbscript):/i.test(raw)) window.open(raw, '_blank', 'noopener,noreferrer');
            };

            row.querySelector('.st-del-test-btn').onclick = (e) => {
                e.preventDefault();
                syncPersonalTestsFromDom();
                studentAdmin.overrides.tests.splice(idx, 1);
                state.hasUnsavedAdminChanges = true;
                renderStudentTestsPanel();
                studentAdmin.hooks.updateCockpitSummaries();
            };
            row.querySelectorAll('input, select').forEach(el => {
                el.addEventListener('change', () => {
                    syncPersonalTestsFromDom();
                    state.hasUnsavedAdminChanges = true;
                    studentAdmin.hooks.updateCockpitSummaries();
                });
            });
            const resetBtn = row.querySelector('.admin-reset-test-btn');
            if (resetBtn) bindTestResetButton(resetBtn);

            container.appendChild(row);
        });
        if (window.lucide) window.lucide.createIcons({ root: container });
    } else {
        if (list.length === 0) {
            container.innerHTML = '<span style="color: var(--text-muted);">В курсе ученика нет тестов.</span>';
            return;
        }
        list.forEach(test => {
            const score = studentAdmin.latestTestsResults[test.id];
            const hasScore = hasTestScore(score);
            const displayScore = hasScore ? score : 'Нет результата';

            const row = document.createElement('div');
            row.className = 'form-row';
            row.style.cssText = 'align-items: center; padding: 12px 0; border-bottom: 1px solid var(--border);';

            const resetBtnHtml = hasScore
                ? `<button type="button" class="btn-secondary admin-reset-test-btn" data-testid="${escapeHtml(test.id)}" style="padding: 4px 10px; font-size: 0.8rem; border-color: var(--error); color: var(--error); margin-left: 12px; transition: all 0.2s;">Сбросить</button>`
                : '';

            row.innerHTML = `
                <div style="flex: 2;">
                    <div style="color: var(--text-main); font-weight: 500; font-size: 1rem;">${escapeHtml(test.title)}</div>
                </div>
                <div style="flex: 1; text-align: right; display: flex; justify-content: flex-end; align-items: center;">
                    <span style="font-weight: 600; font-size: 1.1rem; color: ${hasScore ? 'var(--accent)' : 'var(--text-muted)'};">
                        Результат: ${escapeHtml(displayScore)}
                    </span>
                    ${resetBtnHtml}
                </div>
            `;
            container.appendChild(row);
        });
        if (container.lastElementChild) container.lastElementChild.style.borderBottom = 'none';
        container.querySelectorAll('.admin-reset-test-btn').forEach(bindTestResetButton);
    }
}

export function renderStudentCheckpointsPanel() {
    const banner = document.getElementById('student-cp-mode-banner');
    const inheritBtn = document.getElementById('btn-student-inherit-cp');
    const editorCard = document.getElementById('student-pers-cp-editor-card');
    const persContainer = document.getElementById('admin-student-pers-cp-container');
    const activeContainer = document.getElementById('admin-student-checkpoints-list');
    const detailsArchCp = document.getElementById('details-arch-checkpoints');
    const summaryArchCp = document.getElementById('summary-arch-checkpoints');
    const archCpList = document.getElementById('admin-arch-checkpoints-list');

    const isPers = studentAdmin.overrides.usePersonalCheckpoints;
    if (inheritBtn) inheritBtn.style.display = isPers ? 'inline-flex' : 'none';
    if (banner) banner.style.display = isPers ? 'none' : 'flex';
    if (editorCard) editorCard.style.display = isPers ? 'block' : 'none';

    if (isPers && persContainer) {
        persContainer.innerHTML = '';
        if (studentAdmin.overrides.checkpoints.length === 0) {
            persContainer.innerHTML = '<span style="color: var(--text-muted);">Список срезов пуст. Нажмите «+ Добавить срез».</span>';
        } else {
            studentAdmin.overrides.checkpoints.forEach((cp, idx) => {
                const row = document.createElement('div');
                row.className = 'student-pers-cp-row form-row';
                row.style.cssText = 'align-items: center; padding: 12px; background: var(--bg-main); border: 1px solid var(--border); border-radius: 8px;';
                row.innerHTML = `
                    <input type="hidden" class="st-cp-id">
                    <div class="form-group" style="margin-bottom: 0; flex: 2;"><input type="text" class="form-input st-cp-title" placeholder="Название среза"></div>
                    <div class="form-group" style="margin-bottom: 0; flex: 2;"><input type="text" class="form-input st-cp-url" placeholder="URL задания (опц.)"></div>
                    <div class="form-group" style="margin-bottom: 0; flex: 1;">
                        <select class="form-select st-cp-status">
                            <option value="gray">В перспективе</option>
                            <option value="yellow">Активно</option>
                            <option value="green">Завершено</option>
                        </select>
                    </div>
                    <button type="button" class="btn-secondary st-open-cp-btn" style="padding: 10px 11px; color: var(--accent);" title="Открыть задание среза"><i data-lucide="external-link" style="width: 15px; height: 15px;"></i></button>
                    <button type="button" class="btn-secondary st-del-cp-btn" style="padding: 10px 12px; color: var(--error); border-color: var(--border);" title="Удалить срез">✕</button>
                `;
                row.querySelector('.st-cp-id').value = cp.id;
                row.querySelector('.st-cp-title').value = cp.title || '';
                const cpUrlInput = row.querySelector('.st-cp-url');
                cpUrlInput.value = cp.hw_url || '';
                row.querySelector('.st-cp-status').value = cp.status || 'gray';

                const openCpBtn = row.querySelector('.st-open-cp-btn');
                const syncOpenCpBtn = () => {
                    const hasUrl = Boolean(cpUrlInput.value.trim());
                    openCpBtn.disabled = !hasUrl;
                    openCpBtn.style.opacity = hasUrl ? '1' : '0.35';
                };
                syncOpenCpBtn();
                cpUrlInput.addEventListener('input', syncOpenCpBtn);
                openCpBtn.onclick = (e) => {
                    e.preventDefault();
                    const raw = cpUrlInput.value.trim();
                    if (raw && !/^(javascript|data|vbscript):/i.test(raw)) window.open(raw, '_blank', 'noopener,noreferrer');
                };

                row.querySelector('.st-del-cp-btn').onclick = (e) => {
                    e.preventDefault();
                    syncActiveCheckpointInputsToState();
                    syncPersonalCheckpointsFromDom();
                    studentAdmin.overrides.checkpoints.splice(idx, 1);
                    state.hasUnsavedAdminChanges = true;
                    renderStudentCheckpointsPanel();
                    studentAdmin.hooks.updateCockpitSummaries();
                };
                row.querySelectorAll('.st-cp-status, .st-cp-title, .st-cp-url').forEach(inp => {
                    inp.addEventListener('change', () => {
                        syncActiveCheckpointInputsToState();
                        syncPersonalCheckpointsFromDom();
                        state.hasUnsavedAdminChanges = true;
                        renderStudentCheckpointsPanel();
                        studentAdmin.hooks.updateCockpitSummaries();
                    });
                });
                persContainer.appendChild(row);
            });
            if (window.lucide) window.lucide.createIcons({ root: persContainer });
        }
    }

    const effectiveCps = getEffectiveCheckpointsList();
    const onPreview = (urls, idx, labelPrefix) => studentAdmin.hooks.openPreview(urls, idx, labelPrefix);
    activeContainer.innerHTML = '';
    if (effectiveCps.length > 0) {
        let hasActive = false;
        effectiveCps.forEach(cp => {
            if (cp.status !== 'yellow') return;
            hasActive = true;
            const res = studentAdmin.archive.checkpoints_results?.[cp.id] || { student_hw_url: '', feedback: '' };
            const row = document.createElement('div');
            row.className = 'form-row cp-result-row';
            row.style.cssText = 'margin-bottom: 16px; border-bottom: 1px solid var(--border); padding-bottom: 16px;';
            row.innerHTML = `
                <input type="hidden" class="cp-id">
                <div style="flex: 2; display: flex; flex-direction: column; gap: 8px;">
                    <div class="cp-row-title" style="color: var(--text-main); font-weight: 500; font-size: 1rem;"></div>
                    <div class="link-chips-bar cp-task-chips" style="margin-top: 0;"></div>
                    <div>
                        <textarea class="form-input cp-solurl" placeholder="URL решения (через Enter)" rows="2" style="resize: vertical;"></textarea>
                        <div class="link-chips-bar cp-solurl-chips"></div>
                    </div>
                </div>
                <div style="flex: 3; display: flex; flex-direction: column;">
                    <textarea class="form-input cp-feedback" placeholder="Обратная связь" rows="3" style="resize: vertical;"></textarea>
                </div>
            `;
            row.querySelector('.cp-id').value = cp.id;
            const titleEl = row.querySelector('.cp-row-title');
            titleEl.textContent = cp.title || '(Без названия)';
            titleEl.insertAdjacentHTML('beforeend', ' <span class="tag yellow" style="font-size: 0.7rem; margin-left: 8px;">Активно</span>');

            const taskChipsEl = row.querySelector('.cp-task-chips');
            renderLiveLinkChips(taskChipsEl, cp.hw_url || '', { labelPrefix: 'Задание', onPreview, showOpenAll: false });

            const solInput = row.querySelector('.cp-solurl');
            const solChipsEl = row.querySelector('.cp-solurl-chips');
            solInput.value = res.student_hw_url || '';
            const updateSolChips = () => renderLiveLinkChips(solChipsEl, solInput.value, { labelPrefix: 'Решение', onPreview });
            updateSolChips();
            solInput.addEventListener('input', updateSolChips);

            row.querySelector('.cp-feedback').value = res.feedback || '';
            activeContainer.appendChild(row);
        });
        if (!hasActive) {
            activeContainer.innerHTML = '<span style="color: var(--text-muted);">Нет активных контрольных точек для проверки.</span>';
        }
    } else {
        activeContainer.innerHTML = '<span style="color: var(--text-muted);">Нет контрольных точек.</span>';
    }

    const completedCps = effectiveCps.filter(cp => cp.status === 'green').slice().reverse();
    archCpList.innerHTML = '';
    if (completedCps.length > 0) {
        detailsArchCp.style.display = 'block';
        if (summaryArchCp) summaryArchCp.textContent = `Завершённые контрольные точки (${completedCps.length})`;
        const cpTable = document.createElement('table');
        cpTable.className = 'admin-archive-table';
        const cpRowsHtml = completedCps.map(cp => {
            const res = studentAdmin.archive.checkpoints_results?.[cp.id] || {};
            const hwHtml = formatLinksHtml(cp.hw_url, 'Задание');
            const solHtml = formatLinksHtml(res.student_hw_url, 'Решение', { muted: true });
            const fbHtml = res.feedback && res.feedback.trim()
                ? escapeHtml(res.feedback)
                : '<span style="color: var(--text-muted);">—</span>';
            return `
                <tr>
                    <td style="font-weight: 500; color: var(--text-main);">${escapeHtml(cp.title || '—')}</td>
                    <td>${hwHtml}</td>
                    <td><span class="tag green">Завершено</span></td>
                    <td>${solHtml}</td>
                    <td style="white-space: pre-wrap; color: var(--text-muted);">${fbHtml}</td>
                </tr>
            `;
        }).join('');
        cpTable.innerHTML = `
            <thead>
                <tr>
                    <th style="width: 24%;">Название среза</th>
                    <th style="width: 14%;">Задание</th>
                    <th style="width: 14%;">Статус</th>
                    <th style="width: 16%;">Решение</th>
                    <th>Обратная связь</th>
                </tr>
            </thead>
            <tbody>${cpRowsHtml}</tbody>
        `;
        archCpList.appendChild(cpTable);
    } else {
        detailsArchCp.style.display = 'none';
    }
}

export function renderStudentFlashcardsPanel() {
    const container = document.getElementById('admin-student-fc-checkboxes');
    const banner = document.getElementById('student-fc-mode-banner');
    const inheritBtn = document.getElementById('btn-student-inherit-fc');
    const summaryLabel = document.getElementById('student-fc-summary-label');
    if (!container) return;

    const isPers = studentAdmin.overrides.usePersonalFc;
    if (inheritBtn) inheritBtn.style.display = isPers ? 'inline-flex' : 'none';
    if (banner) banner.style.display = isPers ? 'none' : 'flex';

    if (!isAdminFlashcardsLoaded()) {
        container.innerHTML = '<span style="color: var(--text-muted); font-size: 0.9rem;">Загрузка глобальной базы карточек...</span>';
        return;
    }

    const fcData = getGlobalFlashcardsData() || {};
    const allKeys = Object.keys(fcData);
    if (allKeys.length === 0) {
        container.innerHTML = '<span style="color: var(--text-muted); font-size: 0.9rem;">Глобальная база пуста. Сначала создайте темы в разделе «База карточек».</span>';
        return;
    }

    const effectiveStr = getEffectiveAllowedFc().trim();
    const isAll = effectiveStr === '*';
    const selectedSet = new Set(
        isAll
            ? allKeys.map(k => k.toLowerCase())
            : effectiveStr.split(',').map(s => s.trim().toLowerCase()).filter(Boolean)
    );

    const filterMode = studentAdmin.overrides.fcFilter || 'subject';
    const visibleKeys = allKeys.filter(key => {
        if (filterMode === 'all') return true;
        const subj = fcData[key]?.subject === 'math' ? 'math' : 'physics';
        return subj === state.adminCurrentSubject;
    });

    const totalAllowedCount = isAll ? allKeys.length : allKeys.filter(k => selectedSet.has(k.toLowerCase())).length;
    if (summaryLabel) {
        summaryLabel.textContent = isAll
            ? `Открыты все темы (${allKeys.length})`
            : `Открыто тем: ${totalAllowedCount} из ${allKeys.length}`;
    }

    const disabledAttr = isPers ? '' : 'disabled';
    const readOnlyStyle = isPers ? '' : 'opacity: 0.65; pointer-events: none;';

    let html = `
        <label class="option-label" style="margin-bottom: 6px; background: rgba(255,255,255,0.05); padding: 10px 12px; border-radius: 6px; display: flex; align-items: center; ${readOnlyStyle}">
            <input type="checkbox" id="student-fc-check-all" ${isAll ? 'checked' : ''} ${disabledAttr}>
            <span style="font-weight: 600; margin-left: 10px;">Доступ ко всем темам (*)</span>
        </label>
    `;

    if (visibleKeys.length === 0) {
        html += '<div style="color: var(--text-muted); font-size: 0.9rem; padding: 8px;">Нет тем по текущему предмету. Переключите фильтр на «Все темы».</div>';
    } else {
        visibleKeys.forEach(key => {
            const topic = fcData[key];
            const subj = topic?.subject === 'math' ? 'math' : 'physics';
            const subjTag = subj === 'math'
                ? '<span class="tag green" style="padding: 2px 6px; font-size: 0.7rem; margin-left: 8px;">М</span>'
                : '<span class="tag blue" style="padding: 2px 6px; font-size: 0.7rem; margin-left: 8px;">Ф</span>';
            const isChecked = isAll || selectedSet.has(key.toLowerCase());
            const itemStyle = (isAll || !isPers) ? 'opacity: 0.55; pointer-events: none;' : '';
            html += `
                <label class="option-label student-fc-topic-label" style="padding: 6px 8px; border-radius: 6px; display: flex; align-items: center; ${itemStyle}">
                    <input type="checkbox" class="student-fc-topic-cb" value="${escapeHtml(key)}" ${isChecked ? 'checked' : ''} ${disabledAttr} style="margin-right: 12px;">
                    <span>${escapeHtml(topic?.title || key)}</span>${subjTag}
                    <code style="margin-left: 8px; font-size: 0.78rem; color: var(--text-muted);">(${escapeHtml(key)})</code>
                </label>
            `;
        });
    }

    container.innerHTML = html;

    if (isPers) {
        const checkAllEl = document.getElementById('student-fc-check-all');
        if (checkAllEl) {
            checkAllEl.addEventListener('change', (e) => {
                studentAdmin.overrides.allowedFc = e.target.checked ? '*' : '';
                state.hasUnsavedAdminChanges = true;
                renderStudentFlashcardsPanel();
                studentAdmin.hooks.updateCockpitSummaries();
            });
        }
        container.querySelectorAll('.student-fc-topic-cb').forEach(cb => {
            cb.addEventListener('change', (e) => {
                const keyLower = e.target.value.toLowerCase();
                const nextKeys = new Set(
                    studentAdmin.overrides.allowedFc.trim() === '*'
                        ? allKeys
                        : studentAdmin.overrides.allowedFc.split(',').map(s => s.trim()).filter(Boolean)
                );
                if (e.target.checked) {
                    nextKeys.add(e.target.value);
                } else {
                    for (const existing of Array.from(nextKeys)) {
                        if (existing.toLowerCase() === keyLower) nextKeys.delete(existing);
                    }
                }
                studentAdmin.overrides.allowedFc = Array.from(nextKeys).join(', ');
                state.hasUnsavedAdminChanges = true;
                renderStudentFlashcardsPanel();
                studentAdmin.hooks.updateCockpitSummaries();
            });
        });
    }
}

export function setupOverridesEvents() {
    const enablePersonalTests = (addEmptyRow = false) => {
        if (!studentAdmin.overrides.usePersonalTests) {
            studentAdmin.overrides.usePersonalTests = true;
            studentAdmin.overrides.tests = (studentAdmin.selectedCourseData?.tests_list || []).map(t => ({ ...t }));
        } else {
            syncPersonalTestsFromDom();
        }
        if (addEmptyRow) {
            studentAdmin.overrides.tests.push({
                id: 'test_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
                title: '',
                limit: '',
                questions: '',
                url: '',
                status: 'active'
            });
        }
        state.hasUnsavedAdminChanges = true;
        renderStudentTestsPanel();
        studentAdmin.hooks.updateCockpitSummaries();
    };

    document.getElementById('btn-student-add-test').onclick = (e) => { e.preventDefault(); enablePersonalTests(true); };
    document.getElementById('btn-student-enable-pers-tests').onclick = (e) => { e.preventDefault(); enablePersonalTests(false); };
    document.getElementById('btn-student-inherit-tests').onclick = (e) => {
        e.preventDefault();
        studentAdmin.overrides.usePersonalTests = false;
        studentAdmin.overrides.tests = [];
        state.hasUnsavedAdminChanges = true;
        renderStudentTestsPanel();
        studentAdmin.hooks.updateCockpitSummaries();
    };

    const enablePersonalCheckpoints = (addEmptyRow = false) => {
        syncActiveCheckpointInputsToState();
        if (!studentAdmin.overrides.usePersonalCheckpoints) {
            studentAdmin.overrides.usePersonalCheckpoints = true;
            studentAdmin.overrides.checkpoints = (studentAdmin.selectedCourseData?.checkpoints_list || []).map(c => ({ ...c }));
        } else {
            syncPersonalCheckpointsFromDom();
        }
        if (addEmptyRow) {
            studentAdmin.overrides.checkpoints.push({
                id: 'cp_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
                title: '',
                hw_url: '',
                status: 'yellow'
            });
        }
        state.hasUnsavedAdminChanges = true;
        renderStudentCheckpointsPanel();
        studentAdmin.hooks.updateCockpitSummaries();
    };

    document.getElementById('btn-student-add-cp').onclick = (e) => { e.preventDefault(); enablePersonalCheckpoints(true); };
    document.getElementById('btn-student-enable-pers-cp').onclick = (e) => { e.preventDefault(); enablePersonalCheckpoints(false); };
    document.getElementById('btn-student-inherit-cp').onclick = (e) => {
        e.preventDefault();
        syncActiveCheckpointInputsToState();
        studentAdmin.overrides.usePersonalCheckpoints = false;
        studentAdmin.overrides.checkpoints = [];
        state.hasUnsavedAdminChanges = true;
        renderStudentCheckpointsPanel();
        studentAdmin.hooks.updateCockpitSummaries();
    };

    document.getElementById('btn-student-enable-pers-fc').onclick = (e) => {
        e.preventDefault();
        studentAdmin.overrides.usePersonalFc = true;
        studentAdmin.overrides.allowedFc = studentAdmin.selectedCourseData ? (studentAdmin.selectedCourseData.allowed_flashcards ?? '*') : '*';
        state.hasUnsavedAdminChanges = true;
        renderStudentFlashcardsPanel();
        studentAdmin.hooks.updateCockpitSummaries();
    };
    document.getElementById('btn-student-inherit-fc').onclick = (e) => {
        e.preventDefault();
        studentAdmin.overrides.usePersonalFc = false;
        state.hasUnsavedAdminChanges = true;
        renderStudentFlashcardsPanel();
        studentAdmin.hooks.updateCockpitSummaries();
    };

    document.querySelectorAll('.student-fc-filter-btn').forEach(btn => {
        btn.onclick = (e) => {
            e.preventDefault();
            studentAdmin.overrides.fcFilter = btn.dataset.filter;
            document.querySelectorAll('.student-fc-filter-btn').forEach(b => b.classList.toggle('active', b === btn));
            renderStudentFlashcardsPanel();
        };
    });

    onFlashcardsLoaded(() => {
        if (state.selectedStudentUid) {
            renderStudentFlashcardsPanel();
            studentAdmin.hooks.updateCockpitSummaries();
        }
    });
}
