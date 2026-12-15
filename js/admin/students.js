import {
    db,
    secondaryAuth,
    createUserWithEmailAndPassword,
    signOut,
    doc,
    getDoc,
    setDoc,
    updateDoc,
    collection,
    getDocs,
    query,
    deleteField,
    arrayRemove
} from '../firebase-config.js?v=20261215a';
import { state } from '../state.js?v=20261215a';
import { buildSkillTreeUrl, hasTestScore, escapeHtml, setAdminSubjectUI } from '../ui.js?v=20261215a';
import { renderCourseSelectOptions } from './courses.js?v=20261215a';
import { getGlobalFlashcardsData, isAdminFlashcardsLoaded, onFlashcardsLoaded } from './flashcards.js?v=20261215a';

export function setupAdminStudents() {
    const studentSelector = document.getElementById('admin-student-selector');
    const persTheoryContainer = document.getElementById('admin-personal-theory-container');
    const persHwContainer = document.getElementById('admin-personal-hw-container');
    const persRefContainer = document.getElementById('admin-personal-ref-container');

    let adminArchiveState = { topics: [], hw: [], pending_hw: [], removed_pending_hw: [], checkpoints_results: {}, dirtyCheckpoints: new Set(), isLegacyPhysics: false };
    let adminArchiveEditState = { topic: -1, hw: -1, pendingHw: null };
    let adminSelectedCourseData = null;
    let adminLatestTestsResults = {};
    let adminPersonalOverrides = {
        usePersonalTests: false,
        hadPersonalTests: false,
        tests: [],
        usePersonalCheckpoints: false,
        hadPersonalCheckpoints: false,
        checkpoints: [],
        usePersonalFc: false,
        hadPersonalFc: false,
        allowedFc: '*',
        fcFilter: 'subject'
    };
    let pendingSkillTreeUrl = '';
    let activeModalPanel = null;

    function getEffectiveTestsList() {
        return adminPersonalOverrides.usePersonalTests
            ? adminPersonalOverrides.tests
            : (adminSelectedCourseData?.tests_list || []);
    }

    function getEffectiveCheckpointsList() {
        return adminPersonalOverrides.usePersonalCheckpoints
            ? adminPersonalOverrides.checkpoints
            : (adminSelectedCourseData?.checkpoints_list || []);
    }

    function getEffectiveAllowedFc() {
        if (adminPersonalOverrides.usePersonalFc) {
            return adminPersonalOverrides.allowedFc;
        }
        return adminSelectedCourseData ? (adminSelectedCourseData.allowed_flashcards ?? '*') : '';
    }

    function syncActiveCheckpointInputsToState() {
        document.querySelectorAll('.cp-result-row').forEach(row => {
            const id = row.querySelector('.cp-id').value;
            const url = row.querySelector('.cp-solurl').value.trim();
            const feedback = row.querySelector('.cp-feedback').value.trim();
            const prev = adminArchiveState.checkpoints_results[id];
            const prevUrl = prev?.student_hw_url || '';
            const prevFb = prev?.feedback || '';
            if (url !== prevUrl || feedback !== prevFb) {
                adminArchiveState.dirtyCheckpoints.add(id);
                if (url || feedback) {
                    adminArchiveState.checkpoints_results[id] = { student_hw_url: url, feedback };
                } else {
                    delete adminArchiveState.checkpoints_results[id];
                }
            }
        });
    }

    function syncPersonalTestsFromDom() {
        if (!adminPersonalOverrides.usePersonalTests) return;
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
        adminPersonalOverrides.tests = list;
    }

    function syncPersonalCheckpointsFromDom() {
        if (!adminPersonalOverrides.usePersonalCheckpoints) return;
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
        adminPersonalOverrides.checkpoints = list;
    }

    function bindTestResetButton(btn) {
        btn.onclick = async (e) => {
            e.preventDefault();
            if (btn.dataset.confirm === 'true') {
                btn.innerText = '...';
                try {
                    await setDoc(doc(db, 'students_progress', state.selectedStudentUid), {
                        [state.adminCurrentSubject]: {
                            tests_results: { [btn.dataset.testid]: deleteField() }
                        }
                    }, { merge: true });
                    delete adminLatestTestsResults[btn.dataset.testid];
                    updateCockpitSummaries();
                    btn.parentElement.innerHTML = '<span style="color: var(--text-muted); font-size: 0.9rem;">Сброшено.</span>';
                } catch (err) { console.error(err); }
            } else {
                btn.dataset.confirm = 'true';
                btn.innerText = 'Точно?';
                btn.style.backgroundColor = 'var(--error)';
                btn.style.color = '#fff';
                setTimeout(() => {
                    if (btn && btn.isConnected) {
                        btn.dataset.confirm = 'false';
                        btn.innerText = 'Сбросить';
                        btn.style.background = 'transparent';
                        btn.style.color = 'var(--error)';
                    }
                }, 3000);
            }
        };
    }

    function renderStudentTestsPanel() {
        const container = document.getElementById('admin-student-tests-container');
        const banner = document.getElementById('student-tests-mode-banner');
        const inheritBtn = document.getElementById('btn-student-inherit-tests');
        if (!container) return;

        const isPers = adminPersonalOverrides.usePersonalTests;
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
                const score = adminLatestTestsResults[test.id];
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
                        <button type="button" class="btn-secondary st-del-test-btn" style="padding: 10px 12px; color: var(--error); border-color: var(--border);" title="Удалить тест">✕</button>
                    </div>
                `;
                row.querySelector('.st-test-id').value = test.id;
                row.querySelector('.st-test-title').value = test.title || '';
                row.querySelector('.st-test-limit').value = test.limit || test.details || '';
                row.querySelector('.st-test-questions').value = test.questions || '';
                row.querySelector('.st-test-url').value = test.url || '';
                row.querySelector('.st-test-status').value = test.status || 'active';

                row.querySelector('.st-del-test-btn').onclick = (e) => {
                    e.preventDefault();
                    syncPersonalTestsFromDom();
                    adminPersonalOverrides.tests.splice(idx, 1);
                    state.hasUnsavedAdminChanges = true;
                    renderStudentTestsPanel();
                    updateCockpitSummaries();
                };
                row.querySelectorAll('input, select').forEach(el => {
                    el.addEventListener('change', () => {
                        syncPersonalTestsFromDom();
                        state.hasUnsavedAdminChanges = true;
                        updateCockpitSummaries();
                    });
                });
                const resetBtn = row.querySelector('.admin-reset-test-btn');
                if (resetBtn) bindTestResetButton(resetBtn);

                container.appendChild(row);
            });
        } else {
            if (list.length === 0) {
                container.innerHTML = '<span style="color: var(--text-muted);">В курсе ученика нет тестов.</span>';
                return;
            }
            list.forEach(test => {
                const score = adminLatestTestsResults[test.id];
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

    function renderStudentCheckpointsPanel() {
        const banner = document.getElementById('student-cp-mode-banner');
        const inheritBtn = document.getElementById('btn-student-inherit-cp');
        const editorCard = document.getElementById('student-pers-cp-editor-card');
        const persContainer = document.getElementById('admin-student-pers-cp-container');
        const activeContainer = document.getElementById('admin-student-checkpoints-list');
        const detailsArchCp = document.getElementById('details-arch-checkpoints');
        const summaryArchCp = document.getElementById('summary-arch-checkpoints');
        const archCpList = document.getElementById('admin-arch-checkpoints-list');

        const isPers = adminPersonalOverrides.usePersonalCheckpoints;
        if (inheritBtn) inheritBtn.style.display = isPers ? 'inline-flex' : 'none';
        if (banner) banner.style.display = isPers ? 'none' : 'flex';
        if (editorCard) editorCard.style.display = isPers ? 'block' : 'none';

        if (isPers && persContainer) {
            persContainer.innerHTML = '';
            if (adminPersonalOverrides.checkpoints.length === 0) {
                persContainer.innerHTML = '<span style="color: var(--text-muted);">Список срезов пуст. Нажмите «+ Добавить срез».</span>';
            } else {
                adminPersonalOverrides.checkpoints.forEach((cp, idx) => {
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
                        <button type="button" class="btn-secondary st-del-cp-btn" style="padding: 10px 12px; color: var(--error); border-color: var(--border);" title="Удалить срез">✕</button>
                    `;
                    row.querySelector('.st-cp-id').value = cp.id;
                    row.querySelector('.st-cp-title').value = cp.title || '';
                    row.querySelector('.st-cp-url').value = cp.hw_url || '';
                    row.querySelector('.st-cp-status').value = cp.status || 'gray';

                    row.querySelector('.st-del-cp-btn').onclick = (e) => {
                        e.preventDefault();
                        syncActiveCheckpointInputsToState();
                        syncPersonalCheckpointsFromDom();
                        adminPersonalOverrides.checkpoints.splice(idx, 1);
                        state.hasUnsavedAdminChanges = true;
                        renderStudentCheckpointsPanel();
                        updateCockpitSummaries();
                    };
                    row.querySelector('.st-cp-status').addEventListener('change', () => {
                        syncActiveCheckpointInputsToState();
                        syncPersonalCheckpointsFromDom();
                        state.hasUnsavedAdminChanges = true;
                        renderStudentCheckpointsPanel();
                        updateCockpitSummaries();
                    });
                    row.querySelectorAll('.st-cp-title, .st-cp-url').forEach(inp => {
                        inp.addEventListener('change', () => {
                            syncActiveCheckpointInputsToState();
                            syncPersonalCheckpointsFromDom();
                            state.hasUnsavedAdminChanges = true;
                            renderStudentCheckpointsPanel();
                            updateCockpitSummaries();
                        });
                    });
                    persContainer.appendChild(row);
                });
            }
        }

        const effectiveCps = getEffectiveCheckpointsList();
        activeContainer.innerHTML = '';
        if (effectiveCps.length > 0) {
            let hasActive = false;
            effectiveCps.forEach(cp => {
                if (cp.status !== 'yellow') return;
                hasActive = true;
                const res = adminArchiveState.checkpoints_results?.[cp.id] || { student_hw_url: '', feedback: '' };
                const row = document.createElement('div');
                row.className = 'form-row cp-result-row';
                row.style.cssText = 'margin-bottom: 16px; border-bottom: 1px solid var(--border); padding-bottom: 16px;';
                row.innerHTML = `
                    <input type="hidden" class="cp-id">
                    <div style="flex: 2; display: flex; flex-direction: column; gap: 8px;">
                        <div class="cp-row-title" style="color: var(--text-main); font-weight: 500; font-size: 1rem;"></div>
                        <textarea class="form-input cp-solurl" placeholder="URL решения (через Enter)" rows="2" style="resize: vertical;"></textarea>
                    </div>
                    <div style="flex: 3; display: flex; flex-direction: column;">
                        <textarea class="form-input cp-feedback" placeholder="Обратная связь" rows="3" style="resize: vertical;"></textarea>
                    </div>
                `;
                row.querySelector('.cp-id').value = cp.id;
                const titleEl = row.querySelector('.cp-row-title');
                titleEl.textContent = cp.title || '(Без названия)';
                titleEl.insertAdjacentHTML('beforeend', ` <span class="tag yellow" style="font-size: 0.7rem; margin-left: 8px;">Активно</span>`);
                row.querySelector('.cp-solurl').value = res.student_hw_url || '';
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
                const res = adminArchiveState.checkpoints_results?.[cp.id] || {};
                const hwHtml = formatLinksHtml(cp.hw_url, 'Задание');
                const solHtml = formatLinksHtml(res.student_hw_url, 'Решение', true);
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

    function renderStudentFlashcardsPanel() {
        const container = document.getElementById('admin-student-fc-checkboxes');
        const banner = document.getElementById('student-fc-mode-banner');
        const inheritBtn = document.getElementById('btn-student-inherit-fc');
        const summaryLabel = document.getElementById('student-fc-summary-label');
        if (!container) return;

        const isPers = adminPersonalOverrides.usePersonalFc;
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

        const filterMode = adminPersonalOverrides.fcFilter || 'subject';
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
                    adminPersonalOverrides.allowedFc = e.target.checked ? '*' : '';
                    state.hasUnsavedAdminChanges = true;
                    renderStudentFlashcardsPanel();
                    updateCockpitSummaries();
                });
            }
            container.querySelectorAll('.student-fc-topic-cb').forEach(cb => {
                cb.addEventListener('change', (e) => {
                    const keyLower = e.target.value.toLowerCase();
                    const nextKeys = new Set(
                        adminPersonalOverrides.allowedFc.trim() === '*'
                            ? allKeys
                            : adminPersonalOverrides.allowedFc.split(',').map(s => s.trim()).filter(Boolean)
                    );
                    if (e.target.checked) {
                        nextKeys.add(e.target.value);
                    } else {
                        for (const existing of Array.from(nextKeys)) {
                            if (existing.toLowerCase() === keyLower) nextKeys.delete(existing);
                        }
                    }
                    adminPersonalOverrides.allowedFc = Array.from(nextKeys).join(', ');
                    state.hasUnsavedAdminChanges = true;
                    renderStudentFlashcardsPanel();
                    updateCockpitSummaries();
                });
            });
        }
    }

    const panelOverlay = document.getElementById('student-panel-overlay');

    function ensureSkillTreeLoaded() {
        const iframe = document.getElementById('admin-skilltree-frame');
        const linkDisplay = document.getElementById('admin-skilltree-link-display');
        const copyBtn = document.getElementById('btn-copy-skilltree');
        if (!iframe) return;

        const livePersTree = document.getElementById('admin-pers-skilltree')?.value.trim() || '';
        const rawUrl = livePersTree || adminSelectedCourseData?.skill_tree_url || '';
        pendingSkillTreeUrl = (rawUrl && state.selectedStudentUid)
            ? buildSkillTreeUrl(rawUrl, state.selectedStudentUid, true)
            : '';

        if (pendingSkillTreeUrl) {
            if (iframe.dataset.loadedUrl !== pendingSkillTreeUrl) {
                iframe.src = pendingSkillTreeUrl;
                iframe.dataset.loadedUrl = pendingSkillTreeUrl;
            }
            if (linkDisplay) linkDisplay.textContent = `URL: ${pendingSkillTreeUrl}`;
            if (copyBtn) copyBtn.style.display = 'inline-flex';
            iframe.parentElement.style.display = 'flex';
        } else {
            if (iframe.dataset.loadedUrl) {
                iframe.src = '';
                delete iframe.dataset.loadedUrl;
            }
            if (linkDisplay) linkDisplay.textContent = 'Древо навыков не назначено';
            if (copyBtn) copyBtn.style.display = 'none';
            iframe.parentElement.style.display = 'none';
        }
    }

    function openStudentPanel(panelName) {
        if (!panelOverlay || !panelName) return;
        activeModalPanel = panelName;
        const nameEl = document.getElementById('student-modal-student-name');
        const subjPill = document.getElementById('student-modal-subject-pill');
        if (nameEl) nameEl.textContent = state.adminRawUserData?.name || 'Ученик';
        if (subjPill) {
            const isMath = state.adminCurrentSubject === 'math';
            subjPill.textContent = isMath ? 'Математика' : 'Физика';
            subjPill.className = `tag ${isMath ? 'green' : 'blue'}`;
            subjPill.style.cssText = 'font-size: 0.72rem; padding: 3px 9px;';
        }

        panelOverlay.querySelectorAll('.student-modal-tab').forEach(tab => {
            tab.classList.toggle('active', tab.dataset.panel === panelName);
        });
        panelOverlay.querySelectorAll('.student-modal-panel').forEach(panel => {
            panel.classList.toggle('active', panel.dataset.panel === panelName);
        });

        panelOverlay.classList.add('open');
        const body = panelOverlay.querySelector('.student-modal-body');
        if (body) body.scrollTop = 0;

        if (panelName === 'skilltree') {
            ensureSkillTreeLoaded();
        }
        if (window.lucide) window.lucide.createIcons({ root: panelOverlay });
    }

    function closeStudentPanel() {
        if (!panelOverlay) return;
        syncActiveCheckpointInputsToState();
        syncPersonalTestsFromDom();
        syncPersonalCheckpointsFromDom();
        panelOverlay.classList.remove('open');
        activeModalPanel = null;
        updateCockpitSummaries();
    }

    function updateCockpitSummaries() {
        const isMath = state.adminCurrentSubject === 'math';
        const courseId = isMath
            ? (state.adminRawUserData?.math_course_id || '')
            : (state.adminRawUserData?.physics_course_id || state.adminRawUserData?.course_id || '');
        const isInd = state.adminRawUserData?.is_individual === true;

        const coursePill = document.getElementById('cockpit-course-pill');
        if (coursePill) {
            coursePill.innerHTML = `<span>Курс: <strong style="color: var(--text-main);">${escapeHtml(courseId || 'Не назначен')}</strong></span>`
                + (isInd ? '<span class="tag green" style="font-size: 0.7rem; padding: 2px 8px;">Индивидуально</span>' : '');
        }

        // 1. Текущее занятие
        const persTopic = document.getElementById('admin-pers-topic')?.value.trim() || '';
        const courseTopic = adminSelectedCourseData?.topic_title || '';
        const topicEl = document.getElementById('cockpit-lesson-topic');
        if (topicEl) {
            if (persTopic) {
                topicEl.textContent = persTopic;
                topicEl.style.color = 'var(--text-main)';
            } else if (courseTopic) {
                topicEl.innerHTML = `${escapeHtml(courseTopic)} <span style="font-size: 0.78rem; font-weight: 400; color: var(--text-muted);">(из курса)</span>`;
            } else {
                topicEl.textContent = 'Тема занятия не задана';
                topicEl.style.color = 'var(--text-muted)';
            }
        }

        const persDeadline = document.getElementById('admin-pers-deadline')?.value.trim() || '';
        const finalDeadline = persDeadline || adminSelectedCourseData?.hw_deadline || '';
        const countDomLinks = (container, cls) => {
            if (!container) return 0;
            let n = 0;
            container.querySelectorAll('.' + cls).forEach(el => { if (el.value.trim()) n++; });
            return n;
        };
        const theoryCount = countDomLinks(persTheoryContainer, 'pers-theory-url') + (adminSelectedCourseData?.theory_links?.length || 0);
        const hwFilesCount = countDomLinks(persHwContainer, 'pers-hw-url') + (adminSelectedCourseData?.hw_links?.length || 0);
        const refCount = countDomLinks(persRefContainer, 'pers-ref-url') + (adminSelectedCourseData?.reference_links?.length || 0);

        const lessonMetaEl = document.getElementById('cockpit-lesson-meta');
        if (lessonMetaEl) {
            const parts = [];
            if (finalDeadline) parts.push(`<span>Дедлайн: <strong style="color: var(--text-main);">${escapeHtml(finalDeadline)}</strong></span>`);
            parts.push(`<span>Теория: ${theoryCount} • ДЗ: ${hwFilesCount} • Справ.: ${refCount}</span>`);
            lessonMetaEl.innerHTML = parts.join('');
        }

        const persLink = document.getElementById('admin-pers-link')?.value.trim() || '';
        const courseLink = adminSelectedCourseData?.lesson_link?.trim() || '';
        const finalLessonLink = persLink || courseLink;
        const safeLessonLink = finalLessonLink && !/^(javascript|data|vbscript):/i.test(finalLessonLink) ? finalLessonLink : '';
        const joinBtn = document.getElementById('btn-admin-join-lesson');
        const addLinkBtn = document.getElementById('btn-admin-add-lesson-link');
        if (joinBtn && addLinkBtn) {
            if (safeLessonLink) {
                joinBtn.href = safeLessonLink;
                joinBtn.title = `${persLink ? 'Персональная ссылка ученика' : 'Ссылка из курса'}: ${safeLessonLink}`;
                joinBtn.style.display = 'inline-flex';
                addLinkBtn.style.display = 'none';
            } else {
                joinBtn.href = '#';
                joinBtn.style.display = 'none';
                addLinkBtn.style.display = 'inline-flex';
            }
        }
        const linkSlot = document.getElementById('cockpit-lesson-link-slot');
        if (linkSlot) {
            if (safeLessonLink) {
                const sourceLabel = persLink ? 'индивидуальная' : 'из курса';
                linkSlot.innerHTML = `<span style="font-size: 0.84rem; color: var(--text-muted);">Ссылка на урок подключена (${sourceLabel})</span>`;
            } else {
                linkSlot.innerHTML = `<span style="font-size: 0.84rem; color: var(--text-muted);">Ссылка на урок не добавлена</span>`;
            }
        }

        // 2. Пройденные темы
        const topics = adminArchiveState.topics || [];
        const lastTopic = topics.length > 0 ? topics[topics.length - 1] : null;
        document.getElementById('tile-badge-topics').textContent = String(topics.length);
        document.getElementById('tile-meta-topics').textContent = lastTopic ? `Последняя: ${lastTopic.title || 'Без названия'}` : 'Архив тем пуст';
        document.getElementById('tile-sub-topics').textContent = lastTopic
            ? (lastTopic.material_url ? 'Есть ссылка на материалы' : 'Без ссылки на материалы')
            : 'Нажмите, чтобы открыть таблицу и добавить тему';

        // 3. Архив ДЗ
        const hws = adminArchiveState.hw || [];
        const lastHw = hws.length > 0 ? hws[hws.length - 1] : null;
        document.getElementById('tile-badge-hw').textContent = String(hws.length);
        document.getElementById('tile-meta-hw').textContent = lastHw ? `Последнее: ${lastHw.hw_title || 'Без названия'}` : 'Архив ДЗ пуст';
        document.getElementById('tile-sub-hw').textContent = lastHw
            ? `Всего записей в архиве: ${hws.length}`
            : 'Задания, решения ученика и обратная связь';

        // 4. Контрольные точки
        const cps = getEffectiveCheckpointsList();
        const activeCps = cps.filter(c => c.status === 'yellow');
        const doneCps = cps.filter(c => c.status === 'green');
        document.getElementById('tile-badge-checkpoints').textContent = adminPersonalOverrides.usePersonalCheckpoints
            ? `Индив. (${cps.length})`
            : (activeCps.length > 0 ? `${activeCps.length} акт.` : String(doneCps.length));
        document.getElementById('tile-meta-checkpoints').textContent = cps.length > 0
            ? `Активных: ${activeCps.length} • Завершено: ${doneCps.length}`
            : 'Нет контрольных точек';
        document.getElementById('tile-sub-checkpoints').textContent = activeCps.length > 0
            ? `На проверке: ${activeCps[0].title || 'Срез'}`
            : (adminPersonalOverrides.usePersonalCheckpoints ? 'Индивидуальный список срезов' : 'Наследуются из курса');

        // 5. Тесты
        const tests = getEffectiveTestsList();
        const completedTests = tests.filter(t => hasTestScore(adminLatestTestsResults[t.id])).length;
        document.getElementById('tile-badge-tests').textContent = tests.length > 0 ? `${completedTests}/${tests.length}` : '0';
        document.getElementById('tile-meta-tests').textContent = tests.length > 0
            ? `Пройдено ${completedTests} из ${tests.length}`
            : 'Нет тестов';
        document.getElementById('tile-sub-tests').textContent = adminPersonalOverrides.usePersonalTests
            ? 'Индивидуальный список тестов'
            : 'Наследуются из курса';

        // 6. Флэш-карточки
        const fcBadge = document.getElementById('tile-badge-flashcards');
        const fcMeta = document.getElementById('tile-meta-flashcards');
        const fcSub = document.getElementById('tile-sub-flashcards');
        if (fcBadge && fcMeta && fcSub) {
            fcBadge.textContent = adminPersonalOverrides.usePersonalFc ? 'Индивид.' : 'Из курса';
            if (!isAdminFlashcardsLoaded()) {
                fcMeta.textContent = 'Загрузка базы карточек...';
            } else {
                const fcData = getGlobalFlashcardsData() || {};
                const allKeys = Object.keys(fcData);
                const effFc = getEffectiveAllowedFc().trim();
                if (effFc === '*') {
                    fcMeta.textContent = `Открыты все темы (${allKeys.length})`;
                } else if (!effFc) {
                    fcMeta.textContent = 'Карточки отключены (0 тем)';
                } else {
                    const selSet = new Set(effFc.split(',').map(s => s.trim().toLowerCase()).filter(Boolean));
                    const count = allKeys.filter(k => selSet.has(k.toLowerCase())).length;
                    fcMeta.textContent = `Открыто тем: ${count} из ${allKeys.length}`;
                }
            }
            fcSub.textContent = adminPersonalOverrides.usePersonalFc
                ? 'Персональный доступ настроен'
                : 'Наследуются из базового курса';
        }

        // 7. Древо навыков
        const persTree = document.getElementById('admin-pers-skilltree')?.value.trim() || '';
        const courseTree = adminSelectedCourseData?.skill_tree_url || '';
        const finalTree = persTree || courseTree;
        document.getElementById('tile-badge-skilltree').textContent = persTree ? 'Индивид.' : (courseTree ? 'Из курса' : 'Нет');
        document.getElementById('tile-meta-skilltree').textContent = finalTree ? 'Назначено — открыть во весь экран' : 'Древо навыков не назначено';
        document.getElementById('tile-sub-skilltree').textContent = finalTree || 'Укажите URL в «Текущем занятии» или в курсе';

        // 8. Настройки и курс
        document.getElementById('tile-badge-settings').textContent = isInd ? 'Индивид.' : 'Курс';
        document.getElementById('tile-meta-settings').textContent = courseId ? `Курс: ${courseId}` : 'Курс не назначен';
        const persStart = document.getElementById('admin-pers-start-date')?.value || '';
        const persEnd = document.getElementById('admin-pers-end-date')?.value || '';
        const effStart = persStart || adminSelectedCourseData?.start_date || '';
        const effEnd = persEnd || adminSelectedCourseData?.end_date || '';
        const datesInfo = (effStart && effEnd)
            ? `Прогресс: ${effStart} — ${effEnd}${(persStart || persEnd) ? ' (индив.)' : ''}`
            : 'Смена курса, индивидуальные даты прогресс-бара и режим обучения';
        document.getElementById('tile-sub-settings').textContent = datesInfo;

        if (window.lucide && linkSlot) window.lucide.createIcons({ root: linkSlot });
    }

    function createPersonalLinkRow(container, titleCls, urlCls, titleVal = '', urlVal = '') {
        const row = document.createElement('div');
        row.className = 'form-row';
        row.innerHTML = `<div class="form-group" style="margin-bottom: 0;"><input type="text" class="form-input ${titleCls}" placeholder="Название"></div>
                         <div class="form-group" style="margin-bottom: 0;"><input type="text" class="form-input ${urlCls}" placeholder="URL"></div>
                         <button class="btn-secondary remove-link-btn" style="padding: 12px; color: var(--error); border-color: #333;" title="удалить">✕</button>`;
        row.querySelector('.' + titleCls).value = titleVal || '';
        row.querySelector('.' + urlCls).value = urlVal || '';
        row.querySelector('.remove-link-btn').onclick = (e) => { e.preventDefault(); row.remove(); state.hasUnsavedAdminChanges = true; };
        container.appendChild(row);
    }

    let adminStudentsRoster = [];
    let rosterFilter = 'all';
    let rosterSearch = '';

    function getStudentInitials(name) {
        const clean = (name || '').trim();
        if (!clean) return 'УЧ';
        const parts = clean.split(/\s+/);
        if (parts.length > 1) return (parts[0][0] + parts[1][0]).toUpperCase();
        return clean.substring(0, 2).toUpperCase();
    }

    function getStudentSubjectMeta(data) {
        const physCourse = data?.physics_course_id || data?.course_id || '';
        const mathCourse = data?.math_course_id || '';
        const hasPhys = Boolean(physCourse);
        const hasMath = Boolean(mathCourse);
        let subjClass = 'subj-none';
        if (hasPhys && hasMath) subjClass = 'subj-both';
        else if (hasPhys) subjClass = 'subj-physics';
        else if (hasMath) subjClass = 'subj-math';
        return { physCourse, mathCourse, hasPhys, hasMath, subjClass };
    }

    function updateEditorStudentHeader() {
        const data = state.adminRawUserData || {};
        const nameEl = document.getElementById('editor-student-name');
        const avatarEl = document.getElementById('editor-student-avatar');
        const { subjClass } = getStudentSubjectMeta(data);
        if (nameEl) nameEl.textContent = data.name || 'Без имени';
        if (avatarEl) {
            avatarEl.textContent = getStudentInitials(data.name);
            if (subjClass === 'subj-physics') avatarEl.style.background = '#2196F3';
            else if (subjClass === 'subj-math') avatarEl.style.background = '#4CAF50';
            else if (subjClass === 'subj-both') avatarEl.style.background = 'linear-gradient(135deg, #2196F3 0%, #4CAF50 100%)';
            else avatarEl.style.background = '#555';
        }
    }

    function renderStudentsRoster() {
        const grid = document.getElementById('admin-students-grid');
        const countEl = document.getElementById('admin-roster-count');
        if (!grid) return;

        const q = rosterSearch.trim().toLowerCase();
        const filtered = adminStudentsRoster.filter(({ data, pendingCount }) => {
            const { physCourse, mathCourse, hasPhys, hasMath } = getStudentSubjectMeta(data);
            if (rosterFilter === 'pending' && pendingCount <= 0) return false;
            if (rosterFilter === 'physics' && !hasPhys) return false;
            if (rosterFilter === 'math' && !hasMath) return false;
            if (q) {
                const hay = `${data.name || ''} ${physCourse} ${mathCourse}`.toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });

        if (countEl) {
            countEl.textContent = filtered.length === adminStudentsRoster.length
                ? `Всего: ${adminStudentsRoster.length}`
                : `Показано: ${filtered.length} из ${adminStudentsRoster.length}`;
        }

        grid.innerHTML = '';
        if (filtered.length === 0) {
            grid.innerHTML = '<div class="placeholder-text" style="grid-column: 1 / -1;">Ученики по заданному фильтру не найдены.</div>';
            return;
        }

        filtered.forEach(({ id, data, pendingCount }) => {
            const { physCourse, mathCourse, hasPhys, hasMath, subjClass } = getStudentSubjectMeta(data);
            const card = document.createElement('button');
            card.type = 'button';
            card.className = `roster-card ${subjClass}${pendingCount > 0 ? ' has-pending' : ''}`;

            const coursesParts = [];
            if (physCourse) coursesParts.push(`Ф: ${physCourse}`);
            if (mathCourse) coursesParts.push(`М: ${mathCourse}`);
            const coursesText = coursesParts.length > 0 ? coursesParts.join(' • ') : 'Курс не назначен';

            const tagsHtml = [
                hasPhys ? '<span class="tag blue" style="padding: 2px 8px; font-size: 0.72rem;">Физика</span>' : '',
                hasMath ? '<span class="tag green" style="padding: 2px 8px; font-size: 0.72rem;">Математика</span>' : '',
                data.is_individual ? '<span class="tag gray" style="padding: 2px 8px; font-size: 0.72rem;">Индив.</span>' : ''
            ].filter(Boolean).join('');

            const pendingHtml = pendingCount > 0
                ? `<span class="roster-pending-pill">${pendingCount} ДЗ</span>`
                : '';

            card.innerHTML = `
                <div class="roster-card-top">
                    <div class="roster-avatar">${escapeHtml(getStudentInitials(data.name))}</div>
                    <div style="flex: 1; min-width: 0;">
                        <div class="roster-name">${escapeHtml(data.name || 'Без имени')}</div>
                        <div class="roster-courses-text">${escapeHtml(coursesText)}</div>
                    </div>
                    ${pendingHtml}
                </div>
                <div class="roster-card-tags">
                    ${tagsHtml || '<span class="tag gray" style="padding: 2px 8px; font-size: 0.72rem;">Без предмета</span>'}
                </div>
            `;
            card.onclick = () => selectStudentByUid(id);
            grid.appendChild(card);
        });
    }

    async function selectStudentByUid(uid) {
        if (state.hasUnsavedAdminChanges && state.triggerAdminAutoSave) {
            await state.triggerAdminAutoSave();
        }
        closeStudentPanel();

        state.selectedStudentUid = uid || '';
        if (studentSelector) studentSelector.value = state.selectedStudentUid;

        const rosterView = document.getElementById('admin-students-roster-view');
        const editor = document.getElementById('admin-student-editor');

        if (!state.selectedStudentUid) {
            if (editor) editor.style.display = 'none';
            if (rosterView) rosterView.style.display = 'block';
            state.hasUnsavedAdminChanges = false;
            fetchStudentsForAdmin();
            return;
        }

        state.hasUnsavedAdminChanges = false;
        if (rosterView) rosterView.style.display = 'none';

        const userDoc = await getDoc(doc(db, 'users', state.selectedStudentUid));
        state.adminRawUserData = userDoc.exists() ? userDoc.data() : {};
        updateEditorStudentHeader();

        const hasPhys = Boolean(state.adminRawUserData.physics_course_id || state.adminRawUserData.course_id);
        const hasMath = Boolean(state.adminRawUserData.math_course_id);
        const smartSubject = (!hasPhys && hasMath) ? 'math' : 'physics';
        setAdminSubjectUI(smartSubject);

        renderAdminStudentEditor();
    }

    async function fetchStudentsForAdmin() {
        try {
            const [usersSnap, progressSnap] = await Promise.all([
                getDocs(query(collection(db, "users"))),
                getDocs(collection(db, "students_progress"))
            ]);

            const pendingCounts = {};
            let totalPendingAll = 0;
            progressSnap.forEach((docSnap) => {
                const pList = docSnap.data()?.pending_hw;
                if (Array.isArray(pList) && pList.length > 0) {
                    pendingCounts[docSnap.id] = pList.length;
                    totalPendingAll += pList.length;
                }
            });

            const currentSelection = state.selectedStudentUid || studentSelector.value;
            studentSelector.innerHTML = '<option value="">-- Быстро переключить --</option>';

            const students = [];
            usersSnap.forEach((docSnap) => {
                const data = docSnap.data();
                if (data.role === 'admin') return;
                students.push({
                    id: docSnap.id,
                    data,
                    pendingCount: pendingCounts[docSnap.id] || 0
                });
            });

            // Ученики с непроверенными ДЗ — сверху, далее по алфавиту
            students.sort((a, b) => {
                if (b.pendingCount !== a.pendingCount) return b.pendingCount - a.pendingCount;
                return (a.data.name || '').localeCompare(b.data.name || '', 'ru');
            });

            adminStudentsRoster = students;

            const navPendingBadge = document.getElementById('admin-nav-pending-badge');
            if (navPendingBadge) {
                navPendingBadge.textContent = totalPendingAll > 0 ? String(totalPendingAll) : '';
                navPendingBadge.classList.toggle('visible', totalPendingAll > 0);
            }
            const pendingStudentsCount = students.filter(s => s.pendingCount > 0).length;
            const filterPendingBadge = document.getElementById('roster-filter-pending-count');
            if (filterPendingBadge) {
                filterPendingBadge.textContent = pendingStudentsCount > 0 ? String(pendingStudentsCount) : '';
                filterPendingBadge.classList.toggle('visible', pendingStudentsCount > 0);
            }

            students.forEach(({ id, data, pendingCount }) => {
                const option = document.createElement('option');
                option.value = id;

                const courseString = [];
                const physCourse = data.physics_course_id || data.course_id;
                if (physCourse) courseString.push('Ф: ' + physCourse);
                if (data.math_course_id) courseString.push('М: ' + data.math_course_id);
                const cDisplay = courseString.length > 0 ? courseString.join(' | ') : 'Без курсов';

                const isIndText = data.is_individual ? ' 👤 Индив.' : '';
                const pendingPrefix = pendingCount > 0 ? `🔴 [${pendingCount} ДЗ] ` : '';
                option.textContent = `${pendingPrefix}${data.name || 'Без имени'} (${cDisplay})${isIndText}`;
                studentSelector.appendChild(option);
            });
            if (currentSelection) studentSelector.value = currentSelection;
            renderStudentsRoster();
        } catch (error) {
            console.error("Ошибка загрузки учеников:", error);
            const grid = document.getElementById('admin-students-grid');
            if (grid) {
                grid.innerHTML = `<div class="placeholder-text" style="grid-column: 1 / -1; color: var(--error);">Не удалось загрузить учеников: ${escapeHtml(error.message || 'ошибка сети')}<br><button type="button" class="btn-secondary retry-students-btn" style="margin-top: 12px;">Повторить</button></div>`;
                const retryBtn = grid.querySelector('.retry-students-btn');
                if (retryBtn) retryBtn.onclick = () => fetchStudentsForAdmin();
            }
        }
    }

    function updatePendingTabBadges(hwArray) {
        const list = hwArray || [];
        let physCount = 0;
        let mathCount = 0;
        list.forEach(hw => {
            if (hw.subject === 'math') mathCount++;
            else physCount++;
        });
        const physBadge = document.getElementById('admin-tab-badge-physics');
        const mathBadge = document.getElementById('admin-tab-badge-math');
        if (physBadge) {
            physBadge.textContent = physCount > 0 ? String(physCount) : '';
            physBadge.classList.toggle('visible', physCount > 0);
        }
        if (mathBadge) {
            mathBadge.textContent = mathCount > 0 ? String(mathCount) : '';
            mathBadge.classList.toggle('visible', mathCount > 0);
        }
    }

    function renderPendingHW(hwArray) {
        updatePendingTabBadges(hwArray);
        const list = document.getElementById('admin-pending-hw-list');
        list.innerHTML = '';
        const allItems = hwArray || [];

        const currentSubj = state.adminCurrentSubject;
        const otherSubj = currentSubj === 'physics' ? 'math' : 'physics';
        const visibleItems = allItems.filter(hw => !hw.subject || hw.subject === currentSubj);
        const otherCount = allItems.filter(hw => hw.subject === otherSubj).length;

        const pendingCard = document.getElementById('cockpit-pending-card');
        const pendingCountBadge = document.getElementById('cockpit-pending-count');
        if (pendingCard) pendingCard.classList.toggle('has-pending', visibleItems.length > 0);
        if (pendingCountBadge) {
            pendingCountBadge.textContent = visibleItems.length > 0 ? String(visibleItems.length) : '';
            pendingCountBadge.classList.toggle('visible', visibleItems.length > 0);
        }

        if (visibleItems.length === 0) {
            const emptyMsg = document.createElement('div');
            emptyMsg.style.cssText = 'color: var(--text-muted); font-size: 0.9rem;';
            emptyMsg.textContent = `Нет новых работ по предмету «${currentSubj === 'physics' ? 'Физика' : 'Математика'}».`;
            list.appendChild(emptyMsg);
        } else {
            visibleItems.slice().reverse().forEach((hw) => {
                const item = document.createElement('div');
                item.style.cssText = "display: flex; justify-content: space-between; align-items: center; padding: 12px; background: rgba(0,0,0,0.2); border: 1px solid var(--border); border-radius: 8px; gap: 12px;";
                const d = new Date(hw.timestamp).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
                const urlsHtml = (hw.file_urls || []).map((u, j) => `<a href="${escapeHtml(u)}" class="pdf-link" target="_blank" style="font-size: 0.8rem; margin-right: 12px;">Файл ${j + 1}</a>`).join('');
                const subjTag = hw.subject === 'math'
                    ? '<span class="tag green" style="padding: 2px 8px; font-size: 0.72rem; margin-left: 8px;">Математика</span>'
                    : (hw.subject === 'physics'
                        ? '<span class="tag blue" style="padding: 2px 8px; font-size: 0.72rem; margin-left: 8px;">Физика</span>'
                        : '<span class="tag gray" style="padding: 2px 8px; font-size: 0.72rem; margin-left: 8px;">Без предмета</span>');

                item.innerHTML = `
                    <div style="flex:1;">
                        <div style="font-weight: 500;">Тема: <span style="color: var(--accent-light);">${escapeHtml(hw.topic)}</span>${subjTag}</div>
                        <div style="font-size: 0.8rem; color: var(--text-muted); margin-top: 4px;">Отправлено: ${escapeHtml(d)}</div>
                        <div style="margin-top: 8px;">${urlsHtml}</div>
                    </div>
                    <div style="display: flex; gap: 8px;">
                        <button class="btn-primary btn-eval-pending" data-id="${escapeHtml(hw.id)}" style="padding: 6px 12px; font-size: 0.85rem;">Оценить</button>
                        <button class="btn-danger btn-delete-pending" data-id="${escapeHtml(hw.id)}" style="padding: 6px 12px; font-size: 0.85rem;">Удалить</button>
                    </div>
                `;
                list.appendChild(item);
            });
        }

        if (otherCount > 0) {
            const otherLabel = otherSubj === 'math' ? 'Математике' : 'Физике';
            const notice = document.createElement('div');
            notice.style.cssText = 'margin-top: 8px; padding: 10px 14px; border-radius: 8px; background: rgba(255,255,255,0.03); border: 1px dashed var(--border); display: flex; justify-content: space-between; align-items: center; font-size: 0.85rem; color: var(--text-muted);';
            notice.innerHTML = `<span>Есть ещё непроверенные работы по ${otherLabel}: <strong style="color: var(--text-main);">${otherCount}</strong></span><button type="button" class="btn-secondary switch-other-subj-btn" style="padding: 4px 10px; font-size: 0.8rem;">Перейти</button>`;
            notice.querySelector('.switch-other-subj-btn').onclick = () => {
                const targetTab = document.querySelector(`.admin-subject-tab[data-subject="${otherSubj}"]`);
                if (targetTab) targetTab.click();
            };
            list.appendChild(notice);
        }

        list.querySelectorAll('.btn-delete-pending').forEach(btn => {
            btn.onclick = async (e) => {
                const id = e.target.dataset.id;
                const hwObj = adminArchiveState.pending_hw.find(h => h.id === id);
                if (hwObj && state.selectedStudentUid) {
                    e.target.disabled = true;
                    e.target.textContent = "Удаление...";
                    try {
                        await updateDoc(doc(db, 'students_progress', state.selectedStudentUid), { pending_hw: arrayRemove(hwObj) });
                        adminArchiveState.pending_hw = adminArchiveState.pending_hw.filter(h => h.id !== id);
                        if (adminArchiveEditState.pendingHw === id) adminArchiveEditState.pendingHw = null;
                        renderPendingHW(adminArchiveState.pending_hw);
                        fetchStudentsForAdmin();
                    } catch (err) {
                        console.error(err);
                        e.target.disabled = false;
                        e.target.textContent = "Удалить";
                    }
                }
            };
        });

        list.querySelectorAll('.btn-eval-pending').forEach(btn => {
            btn.onclick = (e) => {
                e.preventDefault();
                const id = e.target.dataset.id;
                const item = adminArchiveState.pending_hw.find(h => h.id === id);
                if (!item) return;

                const wasEditingHw = adminArchiveEditState.hw > -1;
                adminArchiveEditState.hw = -1;
                adminArchiveEditState.pendingHw = item.id;
                document.getElementById('btn-add-arch-hw').innerText = 'Добавить';
                document.getElementById('btn-cancel-arch-hw').style.display = 'none';
                if (wasEditingHw) renderAdminArchiveLists();

                document.getElementById('arch-h-title-input').value = `ДЗ: ${item.topic}`;
                document.getElementById('arch-h-hwurl-input').value = collectActiveUrls(persHwContainer, 'pers-hw-url', adminSelectedCourseData?.hw_links).join(' ');
                document.getElementById('arch-h-solurl-input').value = (item.file_urls || []).join('\n');
                document.getElementById('arch-h-feedback-input').value = '';

                openStudentPanel('hw');
                document.getElementById('arch-h-feedback-input').focus();
                state.hasUnsavedAdminChanges = true;
            };
        });
    }

    function formatLinksHtml(urlStr, labelPrefix, muted = false) {
        if (!urlStr || !urlStr.trim()) return '<span style="color: var(--text-muted);">—</span>';
        const urls = urlStr.split(/\s+/).filter(Boolean);
        if (urls.length === 0) return '<span style="color: var(--text-muted);">—</span>';
        const styleAttr = muted ? ' style="color: var(--text-muted);"' : '';
        return urls.map((u, i) => {
            const label = urls.length > 1 ? `${labelPrefix} ${i + 1}` : labelPrefix;
            return `<a href="${escapeHtml(u)}" class="pdf-link"${styleAttr} target="_blank" rel="noopener noreferrer">${escapeHtml(label)}</a>`;
        }).join('<br>');
    }

    function collectActiveUrls(personalContainer, urlCls, courseLinks) {
        const seen = new Set();
        const addUrlStr = (raw) => {
            if (!raw || typeof raw !== 'string') return;
            raw.split(/\s+/).filter(Boolean).forEach(u => seen.add(u));
        };
        if (personalContainer) {
            personalContainer.querySelectorAll('.' + urlCls).forEach(input => addUrlStr(input.value));
        }
        if (Array.isArray(courseLinks)) {
            courseLinks.forEach(l => addUrlStr(typeof l === 'string' ? l : l?.url));
        }
        return Array.from(seen);
    }

    function resetTopicForm() {
        adminArchiveEditState.topic = -1;
        document.getElementById('btn-add-arch-topic').innerText = 'Добавить';
        document.getElementById('btn-cancel-arch-topic').style.display = 'none';
        document.getElementById('arch-t-title-input').value = '';
        document.getElementById('arch-t-url-input').value = '';
        document.getElementById('arch-t-notes-input').value = '';
    }

    function resetHwForm() {
        adminArchiveEditState.hw = -1;
        adminArchiveEditState.pendingHw = null;
        document.getElementById('btn-add-arch-hw').innerText = 'Добавить';
        document.getElementById('btn-cancel-arch-hw').style.display = 'none';
        document.getElementById('arch-h-title-input').value = '';
        document.getElementById('arch-h-hwurl-input').value = '';
        document.getElementById('arch-h-solurl-input').value = '';
        document.getElementById('arch-h-feedback-input').value = '';
    }

    function bindTwoStepDelete(btn, onConfirm) {
        btn.onclick = (e) => {
            e.preventDefault();
            if (btn.dataset.confirm === 'true') {
                onConfirm();
            } else {
                btn.dataset.confirm = 'true';
                btn.innerText = 'Точно?';
                btn.style.backgroundColor = 'var(--error)';
                btn.style.color = '#fff';
                btn.style.borderColor = 'var(--error)';
                setTimeout(() => {
                    if (btn && btn.isConnected) {
                        btn.dataset.confirm = 'false';
                        btn.innerText = 'Удалить';
                        btn.style.backgroundColor = '';
                        btn.style.color = 'var(--error)';
                        btn.style.borderColor = 'var(--border)';
                    }
                }, 3000);
            }
        };
    }

    function renderAdminArchiveLists() {
        const detailsT = document.getElementById('details-arch-topics');
        const summaryT = document.getElementById('summary-arch-topics');
        const tList = document.getElementById('admin-arch-topics-list');
        const topicsCount = adminArchiveState.topics.length;
        detailsT.style.display = topicsCount > 0 ? 'block' : 'none';
        if (summaryT) summaryT.textContent = `Сохранённые темы (${topicsCount})`;
        tList.innerHTML = '';

        if (topicsCount > 0) {
            const reversedTopics = adminArchiveState.topics.map((item, index) => ({ item, index })).reverse();
            const table = document.createElement('table');
            table.className = 'admin-archive-table';
            const rowsHtml = reversedTopics.map(({ item: t, index: originalIndex }) => {
                const isEditing = originalIndex === adminArchiveEditState.topic;
                const matHtml = formatLinksHtml(t.material_url, 'Материал');
                const notesHtml = t.notes && t.notes.trim()
                    ? escapeHtml(t.notes)
                    : '<span style="color: var(--text-muted);">—</span>';
                return `
                    <tr class="${isEditing ? 'editing-row' : ''}">
                        <td style="font-weight: 500; color: var(--text-main);">${escapeHtml(t.title || '—')}</td>
                        <td>${matHtml}</td>
                        <td style="white-space: pre-wrap; color: var(--text-muted);">${notesHtml}</td>
                        <td style="width: 1%;">
                            <div class="admin-archive-actions">
                                <button class="btn-secondary edit-t-btn" data-index="${originalIndex}" style="padding: 5px 10px; font-size: 0.8rem;">Изменить</button>
                                <button class="btn-secondary del-t-btn" data-index="${originalIndex}" style="padding: 5px 10px; font-size: 0.8rem; color: var(--error); border-color: var(--border);">Удалить</button>
                            </div>
                        </td>
                    </tr>
                `;
            }).join('');

            table.innerHTML = `
                <thead>
                    <tr>
                        <th style="width: 28%;">Тема занятия</th>
                        <th style="width: 18%;">Материалы</th>
                        <th>Заметки</th>
                        <th style="width: 1%;">Действия</th>
                    </tr>
                </thead>
                <tbody>${rowsHtml}</tbody>
            `;
            tList.appendChild(table);

            tList.querySelectorAll('.del-t-btn').forEach(btn => {
                bindTwoStepDelete(btn, () => {
                    const idx = parseInt(btn.dataset.index, 10);
                    adminArchiveState.topics.splice(idx, 1);
                    resetTopicForm();
                    state.hasUnsavedAdminChanges = true;
                    renderAdminArchiveLists();
                });
            });
            tList.querySelectorAll('.edit-t-btn').forEach(btn => {
                btn.onclick = (e) => {
                    e.preventDefault();
                    const idx = parseInt(e.target.dataset.index, 10);
                    const item = adminArchiveState.topics[idx];
                    if (!item) return;
                    document.getElementById('arch-t-title-input').value = item.title || '';
                    document.getElementById('arch-t-url-input').value = item.material_url || '';
                    document.getElementById('arch-t-notes-input').value = item.notes || '';
                    adminArchiveEditState.topic = idx;
                    document.getElementById('btn-add-arch-topic').innerText = 'Сохранить';
                    document.getElementById('btn-cancel-arch-topic').style.display = 'inline-flex';
                    renderAdminArchiveLists();
                    document.getElementById('arch-t-title-input').focus();
                };
            });
        }

        const detailsH = document.getElementById('details-arch-hw');
        const summaryH = document.getElementById('summary-arch-hw');
        const hList = document.getElementById('admin-arch-hw-list');
        const hwCount = adminArchiveState.hw.length;
        detailsH.style.display = hwCount > 0 ? 'block' : 'none';
        if (summaryH) summaryH.textContent = `Сохранённые ДЗ (${hwCount})`;
        hList.innerHTML = '';

        if (hwCount > 0) {
            const reversedHw = adminArchiveState.hw.map((item, index) => ({ item, index })).reverse();
            const table = document.createElement('table');
            table.className = 'admin-archive-table';
            const rowsHtml = reversedHw.map(({ item: h, index: originalIndex }) => {
                const isEditing = originalIndex === adminArchiveEditState.hw;
                const taskHtml = (h.hw_url && h.hw_url.trim())
                    ? formatLinksHtml(h.hw_url, h.hw_title || 'Задание')
                    : `<span style="font-weight: 500; color: var(--text-main);">${escapeHtml(h.hw_title || '—')}</span>`;
                const solHtml = formatLinksHtml(h.student_hw_url, 'Решение', true);
                const feedbackHtml = h.feedback && h.feedback.trim()
                    ? escapeHtml(h.feedback)
                    : '<span style="color: var(--text-muted);">—</span>';
                return `
                    <tr class="${isEditing ? 'editing-row' : ''}">
                        <td>${taskHtml}</td>
                        <td>${solHtml}</td>
                        <td style="white-space: pre-wrap; color: var(--text-muted);">${feedbackHtml}</td>
                        <td style="width: 1%;">
                            <div class="admin-archive-actions">
                                <button class="btn-secondary edit-h-btn" data-index="${originalIndex}" style="padding: 5px 10px; font-size: 0.8rem;">Изменить</button>
                                <button class="btn-secondary del-h-btn" data-index="${originalIndex}" style="padding: 5px 10px; font-size: 0.8rem; color: var(--error); border-color: var(--border);">Удалить</button>
                            </div>
                        </td>
                    </tr>
                `;
            }).join('');

            table.innerHTML = `
                <thead>
                    <tr>
                        <th style="width: 28%;">Задание</th>
                        <th style="width: 18%;">Решение ученика</th>
                        <th>Оценка / Обратная связь</th>
                        <th style="width: 1%;">Действия</th>
                    </tr>
                </thead>
                <tbody>${rowsHtml}</tbody>
            `;
            hList.appendChild(table);

            hList.querySelectorAll('.del-h-btn').forEach(btn => {
                bindTwoStepDelete(btn, () => {
                    const idx = parseInt(btn.dataset.index, 10);
                    adminArchiveState.hw.splice(idx, 1);
                    resetHwForm();
                    state.hasUnsavedAdminChanges = true;
                    renderAdminArchiveLists();
                });
            });
            hList.querySelectorAll('.edit-h-btn').forEach(btn => {
                btn.onclick = (e) => {
                    e.preventDefault();
                    const idx = parseInt(e.target.dataset.index, 10);
                    const item = adminArchiveState.hw[idx];
                    if (!item) return;
                    document.getElementById('arch-h-title-input').value = item.hw_title || '';
                    document.getElementById('arch-h-hwurl-input').value = item.hw_url || '';
                    document.getElementById('arch-h-solurl-input').value = item.student_hw_url || '';
                    document.getElementById('arch-h-feedback-input').value = item.feedback || '';
                    adminArchiveEditState.hw = idx;
                    adminArchiveEditState.pendingHw = null;
                    document.getElementById('btn-add-arch-hw').innerText = 'Сохранить';
                    document.getElementById('btn-cancel-arch-hw').style.display = 'inline-flex';
                    renderAdminArchiveLists();
                    document.getElementById('arch-h-title-input').focus();
                };
            });
        }
    }

    async function renderAdminStudentEditor() {
        state.hasUnsavedAdminChanges = false;
        resetTopicForm();
        resetHwForm();

        document.getElementById('admin-subject-label').textContent = state.adminCurrentSubject === 'physics' ? 'Физика' : 'Математика';

        let courseId = '';
        if (state.adminCurrentSubject === 'physics') {
            courseId = state.adminRawUserData.physics_course_id || state.adminRawUserData.course_id || '';
        } else {
            courseId = state.adminRawUserData.math_course_id || '';
        }

        const isInd = state.adminRawUserData.is_individual === true;
        document.getElementById('admin-change-student-ind').checked = isInd;
        document.getElementById('current-student-course-display').innerHTML = escapeHtml(courseId || 'Не назначен') + (isInd ? ' <span class="tag green" style="font-size: 0.7rem; margin-left: 8px;">Индивидуально</span>' : '');
        renderCourseSelectOptions(
            document.getElementById('admin-change-student-course'),
            state.adminCurrentSubject,
            courseId || '',
            false,
            '-- Выберите новый курс --'
        );

        let courseData = null;
        if (courseId) {
            const courseSnap = await getDoc(doc(db, 'courses', courseId));
            if (courseSnap.exists()) courseData = courseSnap.data();
        }
        adminSelectedCourseData = courseData;

        let progressDataAll = {};
        let isLegacyPhysicsDoc = false;
        const progressSnap = await getDoc(doc(db, 'students_progress', state.selectedStudentUid));
        if (progressSnap.exists()) {
            progressDataAll = progressSnap.data();
            if (!progressDataAll.physics && !progressDataAll.math) {
                isLegacyPhysicsDoc = (state.adminCurrentSubject === 'physics');
                progressDataAll.physics = {
                    personal_topic_title: progressDataAll.personal_topic_title,
                    personal_hw_deadline: progressDataAll.personal_hw_deadline,
                    personal_lesson_link: progressDataAll.personal_lesson_link,
                    personal_skill_tree_url: progressDataAll.personal_skill_tree_url,
                    personal_theory_links: progressDataAll.personal_theory_links,
                    personal_hw_links: progressDataAll.personal_hw_links,
                    personal_reference_links: progressDataAll.personal_reference_links,
                    archive_topics: progressDataAll.archive_topics,
                    checkpoints_results: progressDataAll.checkpoints_results,
                    archive_hw: progressDataAll.archive_hw,
                    tests_results: progressDataAll.tests_results
                };
            }
        }

        const progressData = progressDataAll[state.adminCurrentSubject] || {};
        adminArchiveState.checkpoints_results = { ...(progressData.checkpoints_results || {}) };
        adminArchiveState.dirtyCheckpoints = new Set();
        adminArchiveState.isLegacyPhysics = isLegacyPhysicsDoc;

        document.getElementById('admin-pers-topic').value = progressData.personal_topic_title || '';
        document.getElementById('admin-pers-deadline').value = progressData.personal_hw_deadline || '';
        document.getElementById('admin-pers-link').value = progressData.personal_lesson_link || '';
        document.getElementById('admin-pers-skilltree').value = progressData.personal_skill_tree_url || '';
        document.getElementById('admin-pers-start-date').value = progressData.personal_start_date || '';
        document.getElementById('admin-pers-end-date').value = progressData.personal_end_date || '';

        // Инициализация персональных переопределений (тесты, срезы, карточки)
        const hasPersTests = Array.isArray(progressData.personal_tests_list);
        const hasPersCps = Array.isArray(progressData.personal_checkpoints_list);
        const hasPersFc = typeof progressData.personal_allowed_flashcards === 'string';
        adminPersonalOverrides = {
            usePersonalTests: hasPersTests,
            hadPersonalTests: hasPersTests,
            tests: hasPersTests ? progressData.personal_tests_list.map(t => ({ ...t })) : [],
            usePersonalCheckpoints: hasPersCps,
            hadPersonalCheckpoints: hasPersCps,
            checkpoints: hasPersCps ? progressData.personal_checkpoints_list.map(c => ({ ...c })) : [],
            usePersonalFc: hasPersFc,
            hadPersonalFc: hasPersFc,
            allowedFc: hasPersFc ? progressData.personal_allowed_flashcards : (courseData ? (courseData.allowed_flashcards ?? '*') : '*'),
            fcFilter: 'subject'
        };
        document.querySelectorAll('.student-fc-filter-btn').forEach(b => {
            b.classList.toggle('active', b.dataset.filter === 'subject');
        });

        const treeUrl = progressData.personal_skill_tree_url || courseData?.skill_tree_url || '';
        const iframe = document.getElementById('admin-skilltree-frame');
        const linkDisplay = document.getElementById('admin-skilltree-link-display');
        const copyBtn = document.getElementById('btn-copy-skilltree');

        if (treeUrl && treeUrl.trim()) {
            const finalUrl = buildSkillTreeUrl(treeUrl, state.selectedStudentUid, true);
            pendingSkillTreeUrl = finalUrl;
            linkDisplay.textContent = `URL: ${finalUrl}`;
            copyBtn.style.display = 'inline-flex';
            if (activeModalPanel === 'skilltree') {
                ensureSkillTreeLoaded();
            } else {
                iframe.parentElement.style.display = 'flex';
            }

            copyBtn.onclick = () => {
                const urlToCopy = pendingSkillTreeUrl;
                if (!urlToCopy) return;
                const flashCheck = () => {
                    const oldHtml = copyBtn.innerHTML;
                    copyBtn.innerHTML = '<i data-lucide="check" style="width: 16px; height: 16px; color: var(--accent);"></i>';
                    if (window.lucide) window.lucide.createIcons({ root: copyBtn });
                    setTimeout(() => { copyBtn.innerHTML = oldHtml; if (window.lucide) window.lucide.createIcons({ root: copyBtn }); }, 2000);
                };
                try {
                    navigator.clipboard.writeText(urlToCopy);
                    flashCheck();
                } catch (err) {
                    const textArea = document.createElement("textarea");
                    textArea.value = urlToCopy;
                    document.body.appendChild(textArea);
                    textArea.select();
                    document.execCommand("copy");
                    document.body.removeChild(textArea);
                    flashCheck();
                }
            };
        } else {
            pendingSkillTreeUrl = '';
            if (iframe.dataset.loadedUrl) {
                iframe.src = '';
                delete iframe.dataset.loadedUrl;
            }
            linkDisplay.textContent = 'Древо навыков не назначено';
            iframe.parentElement.style.display = 'none';
            copyBtn.style.display = 'none';
        }

        const results = { ...(progressData.tests_results || {}) };
        adminLatestTestsResults = results;
        renderStudentTestsPanel();

        persTheoryContainer.innerHTML = '';
        persHwContainer.innerHTML = '';
        persRefContainer.innerHTML = '';
        (progressData.personal_theory_links || []).forEach(l => createPersonalLinkRow(persTheoryContainer, 'pers-theory-title', 'pers-theory-url', l.title, l.url));
        (progressData.personal_hw_links || []).forEach(l => createPersonalLinkRow(persHwContainer, 'pers-hw-title', 'pers-hw-url', l.title, l.url));
        (progressData.personal_reference_links || []).forEach(l => createPersonalLinkRow(persRefContainer, 'pers-ref-title', 'pers-ref-url', l.title, l.url));

        renderStudentCheckpointsPanel();
        renderStudentFlashcardsPanel();

        adminArchiveState.pending_hw = progressDataAll.pending_hw || [];
        adminArchiveState.removed_pending_hw = [];
        renderPendingHW(adminArchiveState.pending_hw);

        adminArchiveState.topics = progressData.archive_topics || [];
        adminArchiveState.hw = progressData.archive_hw || [];

        renderAdminArchiveLists();
        updateCockpitSummaries();

        if (window.lucide) window.lucide.createIcons();
        document.getElementById('admin-student-editor').style.display = 'flex';
    }

    document.querySelectorAll('.cockpit-open-panel').forEach(el => {
        el.onclick = (e) => {
            e.preventDefault();
            openStudentPanel(el.dataset.panel);
        };
    });

    document.getElementById('btn-cockpit-archive-now').onclick = (e) => {
        e.preventDefault();
        document.getElementById('btn-quick-archive-topic').click();
        openStudentPanel('topics');
        document.getElementById('arch-t-notes-input').focus();
    };

    document.getElementById('btn-admin-add-lesson-link').onclick = (e) => {
        e.preventDefault();
        openStudentPanel('lesson');
        document.getElementById('admin-pers-link').focus();
    };

    if (panelOverlay) {
        panelOverlay.querySelectorAll('.student-modal-tab').forEach(tab => {
            tab.onclick = (e) => {
                e.preventDefault();
                openStudentPanel(tab.dataset.panel);
            };
        });
        panelOverlay.addEventListener('click', (e) => {
            if (e.target === panelOverlay) closeStudentPanel();
        });
    }

    document.getElementById('student-modal-close-btn').onclick = (e) => {
        e.preventDefault();
        closeStudentPanel();
    };

    document.getElementById('student-modal-save-btn').onclick = async (e) => {
        e.preventDefault();
        const modalBtn = document.getElementById('student-modal-save-btn');
        const modalStatus = document.getElementById('student-modal-save-status');
        const saveBtn = document.getElementById('admin-save-progress');
        if (!saveBtn || saveBtn.disabled) return;
        modalBtn.disabled = true;
        try {
            await saveBtn.onclick();
            updateCockpitSummaries();
            if (modalStatus) {
                modalStatus.textContent = 'Сохранено!';
                setTimeout(() => { modalStatus.textContent = ''; }, 2500);
            }
        } finally {
            modalBtn.disabled = false;
        }
    };

    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        const cModal = document.getElementById('create-student-modal');
        if (cModal && cModal.classList.contains('active')) {
            cModal.classList.remove('active');
            return;
        }
        if (panelOverlay && panelOverlay.classList.contains('open')) {
            closeStudentPanel();
        }
    });

    // Обработчики персональных тестов, срезов и карточек
    const enablePersonalTests = (addEmptyRow = false) => {
        if (!adminPersonalOverrides.usePersonalTests) {
            adminPersonalOverrides.usePersonalTests = true;
            adminPersonalOverrides.tests = (adminSelectedCourseData?.tests_list || []).map(t => ({ ...t }));
        } else {
            syncPersonalTestsFromDom();
        }
        if (addEmptyRow) {
            adminPersonalOverrides.tests.push({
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
        updateCockpitSummaries();
    };
    document.getElementById('btn-student-add-test').onclick = (e) => { e.preventDefault(); enablePersonalTests(true); };
    document.getElementById('btn-student-enable-pers-tests').onclick = (e) => { e.preventDefault(); enablePersonalTests(false); };
    document.getElementById('btn-student-inherit-tests').onclick = (e) => {
        e.preventDefault();
        adminPersonalOverrides.usePersonalTests = false;
        adminPersonalOverrides.tests = [];
        state.hasUnsavedAdminChanges = true;
        renderStudentTestsPanel();
        updateCockpitSummaries();
    };

    const enablePersonalCheckpoints = (addEmptyRow = false) => {
        syncActiveCheckpointInputsToState();
        if (!adminPersonalOverrides.usePersonalCheckpoints) {
            adminPersonalOverrides.usePersonalCheckpoints = true;
            adminPersonalOverrides.checkpoints = (adminSelectedCourseData?.checkpoints_list || []).map(c => ({ ...c }));
        } else {
            syncPersonalCheckpointsFromDom();
        }
        if (addEmptyRow) {
            adminPersonalOverrides.checkpoints.push({
                id: 'cp_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
                title: '',
                hw_url: '',
                status: 'yellow'
            });
        }
        state.hasUnsavedAdminChanges = true;
        renderStudentCheckpointsPanel();
        updateCockpitSummaries();
    };
    document.getElementById('btn-student-add-cp').onclick = (e) => { e.preventDefault(); enablePersonalCheckpoints(true); };
    document.getElementById('btn-student-enable-pers-cp').onclick = (e) => { e.preventDefault(); enablePersonalCheckpoints(false); };
    document.getElementById('btn-student-inherit-cp').onclick = (e) => {
        e.preventDefault();
        syncActiveCheckpointInputsToState();
        adminPersonalOverrides.usePersonalCheckpoints = false;
        adminPersonalOverrides.checkpoints = [];
        state.hasUnsavedAdminChanges = true;
        renderStudentCheckpointsPanel();
        updateCockpitSummaries();
    };

    document.getElementById('btn-student-enable-pers-fc').onclick = (e) => {
        e.preventDefault();
        adminPersonalOverrides.usePersonalFc = true;
        adminPersonalOverrides.allowedFc = adminSelectedCourseData ? (adminSelectedCourseData.allowed_flashcards ?? '*') : '*';
        state.hasUnsavedAdminChanges = true;
        renderStudentFlashcardsPanel();
        updateCockpitSummaries();
    };
    document.getElementById('btn-student-inherit-fc').onclick = (e) => {
        e.preventDefault();
        adminPersonalOverrides.usePersonalFc = false;
        state.hasUnsavedAdminChanges = true;
        renderStudentFlashcardsPanel();
        updateCockpitSummaries();
    };
    document.querySelectorAll('.student-fc-filter-btn').forEach(btn => {
        btn.onclick = (e) => {
            e.preventDefault();
            adminPersonalOverrides.fcFilter = btn.dataset.filter;
            document.querySelectorAll('.student-fc-filter-btn').forEach(b => b.classList.toggle('active', b === btn));
            renderStudentFlashcardsPanel();
        };
    });

    onFlashcardsLoaded(() => {
        if (state.selectedStudentUid) {
            renderStudentFlashcardsPanel();
            updateCockpitSummaries();
        }
    });

    document.querySelectorAll('.admin-subject-tab').forEach(btn => {
        btn.onclick = async (e) => {
            if (state.hasUnsavedAdminChanges && state.triggerAdminAutoSave) {
                await state.triggerAdminAutoSave();
            }
            closeStudentPanel();
            const target = e.target.closest('.admin-subject-tab');
            if (!target) return;
            setAdminSubjectUI(target.dataset.subject);
            if (state.selectedStudentUid) renderAdminStudentEditor();
        };
    });

    document.getElementById('btn-create-student').onclick = async (e) => {
        e.preventDefault();
        const btn = e.target;
        const status = document.getElementById('create-student-status');
        const loginRaw = document.getElementById('admin-new-student-login').value.trim();
        const pwd = document.getElementById('admin-new-student-pwd').value;
        const name = document.getElementById('admin-new-student-name').value.trim();
        const physCourseId = document.getElementById('admin-new-student-physics').value;
        const mathCourseId = document.getElementById('admin-new-student-math').value;
        const isInd = document.getElementById('admin-new-student-ind').checked;

        if (!loginRaw || !pwd || !name) {
            status.textContent = "Заполните все текстовые поля.";
            status.style.color = "var(--error)";
            return;
        }

        const email = loginRaw.includes('@') ? loginRaw : `${loginRaw.toLowerCase().replace(/\s+/g, '')}@platform.local`;
        btn.disabled = true;
        btn.textContent = "Создание...";
        status.textContent = "";

        try {
            const userCredential = await createUserWithEmailAndPassword(secondaryAuth, email, pwd);
            const newUid = userCredential.user.uid;
            await setDoc(doc(db, 'users', newUid), {
                name: name,
                role: 'student',
                course_id: physCourseId,
                physics_course_id: physCourseId,
                math_course_id: mathCourseId,
                is_individual: isInd
            });
            await signOut(secondaryAuth);

            status.textContent = "Ученик создан!";
            status.style.color = "var(--accent)";
            document.getElementById('admin-new-student-login').value = '';
            document.getElementById('admin-new-student-pwd').value = '';
            document.getElementById('admin-new-student-name').value = '';
            fetchStudentsForAdmin();
            setTimeout(() => {
                status.textContent = "";
                const modal = document.getElementById('create-student-modal');
                if (modal) modal.classList.remove('active');
            }, 1000);
        } catch (err) {
            status.textContent = "Ошибка: " + err.message;
            status.style.color = "var(--error)";
        } finally {
            btn.disabled = false;
            btn.textContent = "Создать ученика";
        }
    };

    const createStudentModal = document.getElementById('create-student-modal');
    const closeCreateStudentModal = () => {
        if (createStudentModal) createStudentModal.classList.remove('active');
    };
    document.getElementById('btn-open-create-student-modal').onclick = () => {
        document.getElementById('create-student-status').textContent = '';
        if (createStudentModal) createStudentModal.classList.add('active');
        document.getElementById('admin-new-student-login').focus();
    };
    document.getElementById('close-create-student-modal').onclick = closeCreateStudentModal;
    document.getElementById('cancel-create-student-modal').onclick = closeCreateStudentModal;
    if (createStudentModal) {
        createStudentModal.addEventListener('click', (e) => {
            if (e.target === createStudentModal) closeCreateStudentModal();
        });
    }

    document.getElementById('btn-back-to-roster').onclick = (e) => {
        e.preventDefault();
        selectStudentByUid('');
    };

    const rosterSearchEl = document.getElementById('admin-roster-search');
    if (rosterSearchEl) {
        rosterSearchEl.addEventListener('input', (e) => {
            rosterSearch = e.target.value || '';
            renderStudentsRoster();
        });
    }
    document.querySelectorAll('.roster-filter-btn').forEach(btn => {
        btn.onclick = (e) => {
            e.preventDefault();
            rosterFilter = btn.dataset.filter || 'all';
            document.querySelectorAll('.roster-filter-btn').forEach(b => b.classList.toggle('active', b === btn));
            renderStudentsRoster();
        };
    });

    studentSelector.onchange = async (e) => {
        await selectStudentByUid(e.target.value);
    };

    document.getElementById('btn-change-student-course').onclick = async (e) => {
        e.preventDefault();
        if (!state.selectedStudentUid) return;

        const btn = e.target;
        const status = document.getElementById('change-course-status');
        const newCourseId = document.getElementById('admin-change-student-course').value;
        const isInd = document.getElementById('admin-change-student-ind').checked;

        btn.disabled = true;
        status.textContent = "Сохранение...";
        status.style.color = "var(--text-muted)";

        try {
            const updateField = state.adminCurrentSubject === 'physics' ? 'physics_course_id' : 'math_course_id';
            const payload = { [updateField]: newCourseId, is_individual: isInd };
            if (state.adminCurrentSubject === 'physics') payload['course_id'] = newCourseId;

            await updateDoc(doc(db, 'users', state.selectedStudentUid), payload);

            status.textContent = "Настройки применены!";
            status.style.color = "var(--accent)";

            state.adminRawUserData.is_individual = isInd;
            state.adminRawUserData[updateField] = newCourseId;
            if (state.adminCurrentSubject === 'physics') state.adminRawUserData.course_id = newCourseId;

            await fetchStudentsForAdmin();
            updateEditorStudentHeader();
            renderAdminStudentEditor();
            setTimeout(() => { status.textContent = ""; }, 3000);
        } catch (error) {
            console.error(error);
            status.textContent = "Ошибка при сохранении.";
            status.style.color = "var(--error)";
        } finally {
            btn.disabled = false;
        }
    };

    document.getElementById('admin-add-personal-theory').onclick = (e) => { e.preventDefault(); createPersonalLinkRow(persTheoryContainer, 'pers-theory-title', 'pers-theory-url'); state.hasUnsavedAdminChanges = true; };
    document.getElementById('admin-add-personal-hw').onclick = (e) => { e.preventDefault(); createPersonalLinkRow(persHwContainer, 'pers-hw-title', 'pers-hw-url'); state.hasUnsavedAdminChanges = true; };
    document.getElementById('admin-add-personal-ref').onclick = (e) => { e.preventDefault(); createPersonalLinkRow(persRefContainer, 'pers-ref-title', 'pers-ref-url'); state.hasUnsavedAdminChanges = true; };

    document.getElementById('btn-add-arch-hw').onclick = (e) => {
        e.preventDefault();
        const title = document.getElementById('arch-h-title-input').value.trim();
        const hwUrl = document.getElementById('arch-h-hwurl-input').value.trim();
        const solUrl = document.getElementById('arch-h-solurl-input').value.trim();
        const feedback = document.getElementById('arch-h-feedback-input').value.trim();
        if (!title) return;

        const dupIdx = adminArchiveState.hw.findIndex(h => h.hw_title === title);
        if (dupIdx > -1 && dupIdx !== adminArchiveEditState.hw) {
            const btn = e.target;
            const oldText = btn.innerText;
            btn.innerText = 'Уже существует';
            btn.style.backgroundColor = 'var(--error)';
            setTimeout(() => { btn.innerText = oldText; btn.style.backgroundColor = ''; }, 2000);
            return;
        }

        if (adminArchiveEditState.hw > -1) {
            adminArchiveState.hw[adminArchiveEditState.hw] = { hw_title: title, hw_url: hwUrl, student_hw_url: solUrl, feedback };
            adminArchiveEditState.hw = -1;
            document.getElementById('btn-add-arch-hw').innerText = 'Добавить';
        } else {
            adminArchiveState.hw.push({ hw_title: title, hw_url: hwUrl, student_hw_url: solUrl, feedback });
        }

        if (adminArchiveEditState.pendingHw) {
            const pendingIdx = adminArchiveState.pending_hw.findIndex(p => p.id === adminArchiveEditState.pendingHw);
            if (pendingIdx > -1) {
                const [removed] = adminArchiveState.pending_hw.splice(pendingIdx, 1);
                adminArchiveState.removed_pending_hw.push(removed);
                renderPendingHW(adminArchiveState.pending_hw);
            }
            adminArchiveEditState.pendingHw = null;
        } else if (solUrl) {
            const solUrlClean = solUrl.replace(/\s/g, '');
            const pendingIdx = adminArchiveState.pending_hw.findIndex(p => (p.file_urls || []).join('').replace(/\s/g, '') === solUrlClean);
            if (pendingIdx > -1) {
                const [removed] = adminArchiveState.pending_hw.splice(pendingIdx, 1);
                adminArchiveState.removed_pending_hw.push(removed);
                renderPendingHW(adminArchiveState.pending_hw);
            }
        }

        resetHwForm();
        state.hasUnsavedAdminChanges = true;
        renderAdminArchiveLists();
    };

    document.getElementById('btn-cancel-arch-hw').onclick = (e) => {
        e.preventDefault();
        resetHwForm();
        renderAdminArchiveLists();
    };

    document.getElementById('btn-add-arch-topic').onclick = (e) => {
        e.preventDefault();
        const title = document.getElementById('arch-t-title-input').value.trim();
        const url = document.getElementById('arch-t-url-input').value.trim();
        const notes = document.getElementById('arch-t-notes-input').value.trim();
        if (!title) return;

        const dupIdx = adminArchiveState.topics.findIndex(t => t.title === title);
        if (dupIdx > -1 && dupIdx !== adminArchiveEditState.topic) {
            const btn = e.target;
            const oldText = btn.innerText;
            btn.innerText = 'Уже существует';
            btn.style.backgroundColor = 'var(--error)';
            setTimeout(() => { btn.innerText = oldText; btn.style.backgroundColor = ''; }, 2000);
            return;
        }

        if (adminArchiveEditState.topic > -1) {
            adminArchiveState.topics[adminArchiveEditState.topic] = { title, material_url: url, notes };
        } else {
            adminArchiveState.topics.push({ title, material_url: url, notes });
        }

        resetTopicForm();
        state.hasUnsavedAdminChanges = true;
        renderAdminArchiveLists();
    };

    document.getElementById('btn-cancel-arch-topic').onclick = (e) => {
        e.preventDefault();
        resetTopicForm();
        renderAdminArchiveLists();
    };

    document.getElementById('btn-quick-archive-topic').onclick = (e) => {
        e.preventDefault();
        const persTopic = document.getElementById('admin-pers-topic').value.trim();
        const title = persTopic || adminSelectedCourseData?.topic_title || '';
        const urls = collectActiveUrls(persTheoryContainer, 'pers-theory-url', adminSelectedCourseData?.theory_links);
        document.getElementById('arch-t-title-input').value = title;
        document.getElementById('arch-t-url-input').value = urls.join(' ');
        document.getElementById('arch-t-notes-input').focus();
    };

    document.getElementById('btn-quick-archive-hw').onclick = (e) => {
        e.preventDefault();
        const persTopic = document.getElementById('admin-pers-topic').value.trim();
        const baseTopic = persTopic || adminSelectedCourseData?.topic_title;
        const title = baseTopic ? `ДЗ: ${baseTopic}` : 'Домашнее задание';
        const urls = collectActiveUrls(persHwContainer, 'pers-hw-url', adminSelectedCourseData?.hw_links);
        document.getElementById('arch-h-title-input').value = title;
        document.getElementById('arch-h-hwurl-input').value = urls.join(' ');
        document.getElementById('arch-h-feedback-input').focus();
    };

    document.getElementById('admin-save-progress').onclick = async () => {
        const btn = document.getElementById('admin-save-progress');
        if (!state.selectedStudentUid) return;
        btn.disabled = true;
        btn.textContent = "Сохранение...";
        const status = document.getElementById('admin-progress-status');
        status.textContent = "";

        const getPersonalLinks = (container, titleCls, urlCls) => {
            const arr = [];
            container.querySelectorAll('.form-row').forEach(row => {
                const title = row.querySelector('.' + titleCls).value.trim();
                const url = row.querySelector('.' + urlCls).value.trim();
                if (title || url) arr.push({ title, url });
            });
            return arr;
        };

        syncActiveCheckpointInputsToState();
        syncPersonalTestsFromDom();
        syncPersonalCheckpointsFromDom();

        const cpUpdates = {};
        const nextCheckpoints = { ...(adminArchiveState.checkpoints_results || {}) };
        adminArchiveState.dirtyCheckpoints.forEach(id => {
            if (nextCheckpoints[id]) {
                cpUpdates[id] = nextCheckpoints[id];
            } else {
                cpUpdates[id] = deleteField();
            }
        });

        const subjectPayload = {
            personal_topic_title: document.getElementById('admin-pers-topic').value.trim(),
            personal_hw_deadline: document.getElementById('admin-pers-deadline').value.trim(),
            personal_lesson_link: document.getElementById('admin-pers-link').value.trim(),
            personal_skill_tree_url: document.getElementById('admin-pers-skilltree').value.trim(),
            personal_start_date: document.getElementById('admin-pers-start-date').value,
            personal_end_date: document.getElementById('admin-pers-end-date').value,
            personal_theory_links: getPersonalLinks(persTheoryContainer, 'pers-theory-title', 'pers-theory-url'),
            personal_hw_links: getPersonalLinks(persHwContainer, 'pers-hw-title', 'pers-hw-url'),
            personal_reference_links: getPersonalLinks(persRefContainer, 'pers-ref-title', 'pers-ref-url'),
            archive_topics: adminArchiveState.topics,
            archive_hw: adminArchiveState.hw
        };

        if (adminPersonalOverrides.usePersonalTests) {
            subjectPayload.personal_tests_list = adminPersonalOverrides.tests.filter(t => t.title);
        } else if (adminPersonalOverrides.hadPersonalTests) {
            subjectPayload.personal_tests_list = deleteField();
        }

        if (adminPersonalOverrides.usePersonalCheckpoints) {
            subjectPayload.personal_checkpoints_list = adminPersonalOverrides.checkpoints.filter(c => c.title);
        } else if (adminPersonalOverrides.hadPersonalCheckpoints) {
            subjectPayload.personal_checkpoints_list = deleteField();
        }

        if (adminPersonalOverrides.usePersonalFc) {
            subjectPayload.personal_allowed_flashcards = adminPersonalOverrides.allowedFc;
        } else if (adminPersonalOverrides.hadPersonalFc) {
            subjectPayload.personal_allowed_flashcards = deleteField();
        }

        if (adminArchiveState.isLegacyPhysics && Object.keys(nextCheckpoints).length > 0) {
            subjectPayload.checkpoints_results = nextCheckpoints;
        } else if (Object.keys(cpUpdates).length > 0) {
            subjectPayload.checkpoints_results = cpUpdates;
        }

        const progressPayload = {
            [state.adminCurrentSubject]: subjectPayload
        };
        if (adminArchiveState.removed_pending_hw.length > 0) {
            progressPayload.pending_hw = arrayRemove(...adminArchiveState.removed_pending_hw);
        }

        try {
            const hadRemovedPending = adminArchiveState.removed_pending_hw.length > 0;
            await setDoc(doc(db, 'students_progress', state.selectedStudentUid), progressPayload, { merge: true });
            adminArchiveState.removed_pending_hw = [];
            adminArchiveState.checkpoints_results = nextCheckpoints;
            adminArchiveState.dirtyCheckpoints = new Set();
            adminArchiveState.isLegacyPhysics = false;
            adminPersonalOverrides.hadPersonalTests = adminPersonalOverrides.usePersonalTests;
            adminPersonalOverrides.hadPersonalCheckpoints = adminPersonalOverrides.usePersonalCheckpoints;
            adminPersonalOverrides.hadPersonalFc = adminPersonalOverrides.usePersonalFc;
            status.textContent = "Успешно сохранено!";
            state.hasUnsavedAdminChanges = false;
            updateCockpitSummaries();
            if (hadRemovedPending) fetchStudentsForAdmin();
            setTimeout(() => { status.textContent = ""; }, 3000);
        } catch (error) {
            console.error(error);
            status.textContent = "Ошибка при сохранении.";
        } finally {
            btn.disabled = false;
            btn.textContent = "Сохранить прогресс";
        }
    };

    fetchStudentsForAdmin();
}
