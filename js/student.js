import { db, doc, getDoc, setDoc, onSnapshot } from './firebase-config.js?v=20261215a';
import { state } from './state.js?v=20261215a';
import { buildSkillTreeUrl, hasTestScore, setStudentSubjectUI, createSafeLinkElement, escapeHtml } from './ui.js?v=20261215a';

let lastFcPayloadSignature = null;
let cachedFcPayload = null;
let activeStudentPanel = null;
let pendingStudentSkillTreeUrl = '';

function ensureStudentSkillTreeLoaded() {
    const skillTree = document.getElementById('skilltree-frame');
    const skillTreePlaceholder = document.getElementById('skilltree-placeholder');
    if (!skillTree || !skillTreePlaceholder) return;

    if (pendingStudentSkillTreeUrl) {
        if (skillTree.dataset.loadedUrl !== pendingStudentSkillTreeUrl) {
            skillTree.src = pendingStudentSkillTreeUrl;
            skillTree.dataset.loadedUrl = pendingStudentSkillTreeUrl;
        }
        skillTree.style.display = 'block';
        skillTreePlaceholder.style.display = 'none';
        skillTree.parentElement.style.alignItems = 'stretch';
        skillTree.parentElement.style.justifyContent = 'flex-start';
    } else {
        if (skillTree.dataset.loadedUrl) {
            skillTree.src = '';
            delete skillTree.dataset.loadedUrl;
        }
        skillTree.style.display = 'none';
        skillTreePlaceholder.style.display = 'block';
        skillTree.parentElement.style.alignItems = 'center';
        skillTree.parentElement.style.justifyContent = 'center';
    }
}

function openStudentViewPanel(panelName) {
    const overlay = document.getElementById('student-view-overlay');
    const modalBody = document.getElementById('student-view-modal-body');
    if (!overlay || !panelName) return;

    activeStudentPanel = panelName;
    const pill = document.getElementById('student-view-subject-pill');
    if (pill) {
        const isMath = state.studentCurrentSubject === 'math';
        pill.textContent = isMath ? 'Математика' : 'Физика';
        pill.className = `tag ${isMath ? 'green' : 'blue'}`;
        pill.style.cssText = 'font-size: 0.76rem; padding: 3px 10px;';
    }

    overlay.querySelectorAll('.student-view-tab').forEach(tab => {
        tab.classList.toggle('active', tab.dataset.panel === panelName);
    });
    overlay.querySelectorAll('.student-view-panel').forEach(panel => {
        panel.classList.toggle('active', panel.dataset.panel === panelName);
    });

    if (modalBody) {
        modalBody.classList.toggle('fullscreen-embed', panelName === 'skilltree' || panelName === 'flashcards');
        modalBody.scrollTop = 0;
    }

    overlay.classList.add('open');

    if (panelName === 'skilltree') {
        ensureStudentSkillTreeLoaded();
    } else if (panelName === 'flashcards' && cachedFcPayload) {
        const fcIframe = document.getElementById('student-fc-iframe');
        if (fcIframe && fcIframe.contentWindow) {
            fcIframe.contentWindow.postMessage({ type: 'LOAD_FLASHCARDS', data: cachedFcPayload.data, theme: cachedFcPayload.theme }, '*');
        }
    }
    if (window.lucide) window.lucide.createIcons({ root: overlay });
}

function closeStudentViewPanel() {
    const overlay = document.getElementById('student-view-overlay');
    if (!overlay) return;
    overlay.classList.remove('open');
    activeStudentPanel = null;
}

export function setupStudentLogic() {
    // Переключение предметов ученика
    document.querySelectorAll('.student-subject-tab').forEach(btn => {
        btn.onclick = (e) => {
            const target = e.target.closest('.student-subject-tab');
            if (!target) return;
            closeStudentViewPanel();
            setStudentSubjectUI(target.dataset.subject);
            if (state.currentUserUid) loadStudentSubjectData();
        };
    });

    // Открытие плиток и навигация в оверлее ученика
    document.querySelectorAll('.student-open-panel').forEach(tile => {
        tile.onclick = (e) => {
            e.preventDefault();
            openStudentViewPanel(tile.dataset.panel);
        };
    });

    const overlay = document.getElementById('student-view-overlay');
    if (overlay) {
        overlay.querySelectorAll('.student-view-tab').forEach(tab => {
            tab.onclick = (e) => {
                e.preventDefault();
                openStudentViewPanel(tab.dataset.panel);
            };
        });
        overlay.addEventListener('click', (e) => {
            if (e.target === overlay) closeStudentViewPanel();
        });
    }

    const closeBtn = document.getElementById('student-view-close-btn');
    if (closeBtn) {
        closeBtn.onclick = (e) => {
            e.preventDefault();
            closeStudentViewPanel();
        };
    }

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && overlay && overlay.classList.contains('open')) {
            const testOverlay = document.getElementById('test-overlay');
            if (testOverlay && testOverlay.classList.contains('active')) return;
            closeStudentViewPanel();
        }
    });

    // Сообщения из встроенных тестов (iframe)
    window.addEventListener('message', async (event) => {
        const data = event.data;
        if (data && data.type === 'CLOSE_TEST') {
            window.closeTestOverlay();
        } else if (data && data.type === 'TEST_COMPLETED') {
            if (state.currentUserUid && data.testId && hasTestScore(data.score)) {
                try {
                    const studentRef = doc(db, 'students_progress', state.currentUserUid);
                    await setDoc(studentRef, {
                        [state.studentCurrentSubject]: {
                            tests_results: {
                                [data.testId]: data.score
                            }
                        }
                    }, { merge: true });
                } catch (e) {
                    console.error("Ошибка сохранения результата:", e);
                }
            }
        }
    });
}

export function loadStudentSubjectData() {
    lastFcPayloadSignature = null;
    cachedFcPayload = null;
    if (state.unsubCourse) { state.unsubCourse(); state.unsubCourse = null; }
    if (state.unsubProgress) { state.unsubProgress(); state.unsubProgress = null; }

    let courseId = '';
    if (state.studentCurrentSubject === 'physics') {
        courseId = state.studentRawDbData.physics_course_id || state.studentRawDbData.course_id || '';
    } else {
        courseId = state.studentRawDbData.math_course_id || '';
    }

    document.getElementById('profile-course').textContent = courseId || (state.studentRawDbData.is_individual ? 'Индивидуальное обучение' : 'Курс не назначен');

    if (courseId) {
        state.unsubCourse = onSnapshot(doc(db, 'courses', courseId), (docSnap) => {
            state.currentCourseData = docSnap.exists() ? docSnap.data() : null;
            updateStudentDashboardUI();
            renderArchive();
        });
    } else {
        state.currentCourseData = null;
        updateStudentDashboardUI();
        renderArchive();
    }

    state.unsubProgress = onSnapshot(doc(db, 'students_progress', state.currentUserUid), (docSnap) => {
        if (docSnap.exists()) {
            const rawData = docSnap.data();
            if (state.studentCurrentSubject === 'physics') {
                state.currentProgressData = rawData.physics || rawData;
            } else {
                state.currentProgressData = rawData.math || {};
            }
        } else {
            state.currentProgressData = null;
        }
        updateStudentDashboardUI();
        renderArchive();
    });
}

export function renderArchive() {
    const topicsContainer = document.getElementById('dash-archive-topics-container');
    const checkContainer = document.getElementById('dash-archive-checkpoints-container');
    const hwContainer = document.getElementById('dash-archive-hw-container');
    if (!topicsContainer || !checkContainer || !hwContainer) return;

    const topics = state.currentProgressData?.archive_topics?.slice().reverse() || [];
    topicsContainer.innerHTML = '';
    if (topics.length === 0) {
        topicsContainer.innerHTML = '<tr><td colspan="3" class="placeholder-text">Нет данных</td></tr>';
    } else {
        let htmlStr = '';
        topics.forEach(t => {
            let matUrl = '-';
            if (t.material_url) {
                const urls = t.material_url.split(/\s+/).filter(Boolean);
                matUrl = urls.map((u, i) => `<a href="${escapeHtml(u)}" class="pdf-link" target="_blank">${urls.length > 1 ? 'Материал ' + (i + 1) : 'Материал'}</a>`).join('<br>');
            }
            htmlStr += `<tr><td>${escapeHtml(t.title || '-')}</td><td>${matUrl}</td><td style="white-space: pre-wrap; line-height: 1.4;">${escapeHtml(t.notes || '-')}</td></tr>`;
        });
        topicsContainer.innerHTML = htmlStr;
    }

    const hasPersonalCps = Array.isArray(state.currentProgressData?.personal_checkpoints_list);
    const checksSource = hasPersonalCps
        ? state.currentProgressData.personal_checkpoints_list
        : (state.currentCourseData?.checkpoints_list || []);
    const checks = checksSource.slice().reverse();
    const checkResults = state.currentProgressData?.checkpoints_results || {};
    checkContainer.innerHTML = '';
    if (checks.length === 0) {
        checkContainer.innerHTML = '<tr><td colspan="5" class="placeholder-text">Нет данных</td></tr>';
    } else {
        let htmlStr = '';
        checks.forEach(c => {
            const res = checkResults[c.id] || {};
            let badge = '';
            if (c.status === 'green') badge = '<span class="tag green">Завершено</span>';
            else if (c.status === 'yellow') badge = '<span class="tag yellow">Активно</span>';
            else badge = '<span class="tag gray">В перспективе</span>';

            let hwLink = '-';
            if (c.hw_url) {
                const hwUrls = c.hw_url.split(/\s+/).filter(Boolean);
                if (hwUrls.length > 0) {
                    if (c.status === 'gray') {
                        hwLink = `<span style="color: var(--text-muted); font-size: 0.85rem; cursor: not-allowed;" title="Пока недоступно">Задание</span>`;
                    } else {
                        hwLink = hwUrls.map((u, i) => `<a href="${escapeHtml(u)}" class="pdf-link" target="_blank" style="font-size: 0.85rem;">Задание${hwUrls.length > 1 ? ' ' + (i + 1) : ''}</a>`).join('<br>');
                    }
                }
            }

            let solLink = '-';
            if (res.student_hw_url) {
                const solUrls = res.student_hw_url.split(/\s+/).filter(Boolean);
                if (solUrls.length > 0) {
                    solLink = solUrls.map((u, i) => `<a href="${escapeHtml(u)}" class="pdf-link" target="_blank" style="font-size: 0.85rem; color: var(--text-muted);">Решение${solUrls.length > 1 ? ' ' + (i + 1) : ''}</a>`).join('<br>');
                }
            }

            htmlStr += `<tr><td>${escapeHtml(c.title || '-')}</td><td>${hwLink}</td><td>${badge}</td><td>${solLink}</td><td style="white-space: pre-wrap; line-height: 1.4;">${escapeHtml(res.feedback || '-')}</td></tr>`;
        });
        checkContainer.innerHTML = htmlStr;
    }

    const hws = state.currentProgressData?.archive_hw?.slice().reverse() || [];
    hwContainer.innerHTML = '';
    if (hws.length === 0) {
        hwContainer.innerHTML = '<tr><td colspan="3" class="placeholder-text">Нет данных</td></tr>';
    } else {
        let htmlStr = '';
        hws.forEach(h => {
            let taskUrl = escapeHtml(h.hw_title || '-');
            if (h.hw_url) {
                const urls = h.hw_url.split(/\s+/).filter(Boolean);
                taskUrl = urls.map((u, i) => `<a href="${escapeHtml(u)}" class="pdf-link" target="_blank">${escapeHtml(h.hw_title || 'Задание')} ${urls.length > 1 ? (i + 1) : ''}</a>`).join('<br>');
            }

            let solUrl = '-';
            if (h.student_hw_url) {
                const urls = h.student_hw_url.split(/\s+/).filter(Boolean);
                solUrl = urls.map((u, i) => `<a href="${escapeHtml(u)}" class="pdf-link" style="color: var(--text-muted);" target="_blank">Решение ${urls.length > 1 ? (i + 1) : ''}</a>`).join('<br>');
            }
            htmlStr += `<tr><td>${taskUrl}</td><td>${solUrl}</td><td style="white-space: pre-wrap; line-height: 1.4;">${escapeHtml(h.feedback || '-')}</td></tr>`;
        });
        hwContainer.innerHTML = htmlStr;
    }

    // Обновляем живые счётчики на плитках архивов ученика
    const topicsBadge = document.getElementById('st-tile-badge-topics');
    const topicsMeta = document.getElementById('st-tile-meta-topics');
    if (topicsBadge && topicsMeta) {
        topicsBadge.textContent = String(topics.length);
        topicsMeta.textContent = topics.length > 0 ? `Последняя: ${topics[0].title || 'Без названия'}` : 'Пока нет пройденных тем';
    }

    const hwBadge = document.getElementById('st-tile-badge-hw');
    const hwMeta = document.getElementById('st-tile-meta-hw');
    if (hwBadge && hwMeta) {
        hwBadge.textContent = String(hws.length);
        hwMeta.textContent = hws.length > 0 ? `Последнее: ${hws[0].hw_title || 'Без названия'}` : 'Пока нет проверенных ДЗ';
    }

    const cpBadge = document.getElementById('st-tile-badge-checkpoints');
    const cpMeta = document.getElementById('st-tile-meta-checkpoints');
    if (cpBadge && cpMeta) {
        const activeCps = checks.filter(c => c.status === 'yellow').length;
        const doneCps = checks.filter(c => c.status === 'green').length;
        cpBadge.textContent = activeCps > 0 ? `${activeCps} акт.` : String(doneCps);
        cpMeta.textContent = checks.length > 0 ? `Активных: ${activeCps} • Завершено: ${doneCps}` : 'Нет контрольных точек';
    }
}

export function updateStudentDashboardUI() {
    const baseSrc = state.currentProgressData?.personal_skill_tree_url || state.currentCourseData?.skill_tree_url;
    pendingStudentSkillTreeUrl = (baseSrc && baseSrc.trim())
        ? buildSkillTreeUrl(baseSrc, state.currentUserUid, false)
        : '';

    if (activeStudentPanel === 'skilltree') {
        ensureStudentSkillTreeLoaded();
    }

    const treeBadge = document.getElementById('st-tile-badge-skilltree');
    const treeMeta = document.getElementById('st-tile-meta-skilltree');
    if (treeBadge && treeMeta) {
        treeBadge.textContent = pendingStudentSkillTreeUrl ? 'Открыть' : 'Нет';
        treeMeta.textContent = pendingStudentSkillTreeUrl ? 'Интерактивная карта прогресса' : 'Древо навыков пока не назначено';
    }

    const progContainer = document.getElementById('course-progress-container');
    const rawStartDate = state.currentProgressData?.personal_start_date || state.currentCourseData?.start_date;
    const rawEndDate = state.currentProgressData?.personal_end_date || state.currentCourseData?.end_date;
    if (rawStartDate && rawEndDate) {
        const startDate = new Date(rawStartDate);
        const endDate = new Date(rawEndDate);
        const now = new Date();

        if (!isNaN(startDate) && !isNaN(endDate) && endDate > startDate) {
            let percent = 0;
            if (now >= endDate) { percent = 100; }
            else if (now <= startDate) { percent = 0; }
            else { percent = Math.round(((now - startDate) / (endDate - startDate)) * 100); }

            document.getElementById('course-progress-fill').style.width = `${percent}%`;
            document.getElementById('course-progress-percent').textContent = `${percent}%`;

            const options = { day: 'numeric', month: 'short', year: 'numeric' };
            const startStr = startDate.toLocaleDateString('ru-RU', options);
            const endStr = endDate.toLocaleDateString('ru-RU', options);
            document.getElementById('course-progress-dates').textContent = `${startStr} — ${endStr}`;

            progContainer.style.display = 'block';
        } else {
            progContainer.style.display = 'none';
        }
    } else {
        progContainer.style.display = 'none';
    }

    const pTopic = state.currentProgressData?.personal_topic_title;
    const cTopic = state.currentCourseData?.topic_title || '';
    const finalTopic = pTopic || cTopic;
    const topicTitleEl = document.getElementById('dash-topic-title');
    if (topicTitleEl) {
        topicTitleEl.textContent = finalTopic || 'Тема занятия пока не задана';
        topicTitleEl.style.color = finalTopic ? 'var(--text-main)' : 'var(--text-muted)';
    }

    const pDeadline = state.currentProgressData?.personal_hw_deadline;
    const cDeadline = state.currentCourseData?.hw_deadline;
    const finalDeadline = pDeadline || cDeadline;
    document.getElementById('dash-hw-deadline').textContent = finalDeadline ? `Дедлайн: ${finalDeadline}` : '';

    updateDashboardLinks();
    renderTests();

    const fcIframe = document.getElementById('student-fc-iframe');
    if (fcIframe) {
        getDoc(doc(db, 'courses', '_global_flashcards_')).then(fcSnap => {
            const globalData = fcSnap.exists() ? JSON.parse(fcSnap.data().json_data || '{}') : {};
            const hasPersonalFc = state.currentProgressData && typeof state.currentProgressData.personal_allowed_flashcards === 'string';
            const rawAllowed = hasPersonalFc
                ? state.currentProgressData.personal_allowed_flashcards
                : (state.currentCourseData ? (state.currentCourseData.allowed_flashcards ?? '*') : '');
            const allowedStr = rawAllowed.trim();
            let filteredData = {};

            if (allowedStr === '*') {
                filteredData = globalData;
            } else if (allowedStr !== '') {
                const allowedKeys = allowedStr.split(',').map(k => k.trim().toLowerCase()).filter(Boolean);
                for (const key in globalData) {
                    if (allowedKeys.includes(key.toLowerCase())) {
                        filteredData[key] = globalData[key];
                    }
                }
            }

            const theme = state.studentCurrentSubject;
            cachedFcPayload = { data: filteredData, theme };
            const fcCount = Object.keys(filteredData).length;
            const fcBadge = document.getElementById('st-tile-badge-flashcards');
            const fcMeta = document.getElementById('st-tile-meta-flashcards');
            if (fcBadge && fcMeta) {
                fcBadge.textContent = fcCount > 0 ? `${fcCount} тем` : 'Нет тем';
                fcMeta.textContent = fcCount > 0 ? `Доступно тем для повторения: ${fcCount}` : 'Пока нет открытых тем';
            }
            const signature = JSON.stringify({ theme, data: filteredData });
            const sendCards = () => {
                if (fcIframe.contentWindow) {
                    fcIframe.contentWindow.postMessage({ type: 'LOAD_FLASHCARDS', data: filteredData, theme }, '*');
                }
            };
            fcIframe.onload = sendCards;
            if (signature !== lastFcPayloadSignature) {
                lastFcPayloadSignature = signature;
                sendCards();
            }
        }).catch(e => console.error("Ошибка загрузки базы карточек", e));
    }
}

function updateDashboardLinks() {
    const theoryContainer = document.getElementById('dash-theory-links-container');
    const hwContainer = document.getElementById('dash-hw-links-container');
    const refContainer = document.getElementById('dash-ref-links-container');
    const lessonLinkContainer = document.getElementById('dash-lesson-link-container');

    if (!theoryContainer || !hwContainer || !refContainer) return;

    theoryContainer.innerHTML = '';
    hwContainer.innerHTML = '';
    refContainer.innerHTML = '';

    let hasTheory = false;
    if (state.currentCourseData?.theory_links && Array.isArray(state.currentCourseData.theory_links)) {
        state.currentCourseData.theory_links.forEach((link, index) => {
            const url = typeof link === 'string' ? link : link.url;
            const title = typeof link === 'string' ? `Материал ${index + 1}` : (link.title || 'Материал теории');
            if (url) {
                theoryContainer.appendChild(createSafeLinkElement(url, title, 'file-text'));
                hasTheory = true;
            }
        });
    }
    if (state.currentProgressData?.personal_theory_links && Array.isArray(state.currentProgressData.personal_theory_links)) {
        state.currentProgressData.personal_theory_links.forEach(link => {
            if (link.url) {
                theoryContainer.appendChild(createSafeLinkElement(link.url, link.title || 'Теория', 'file-text'));
                hasTheory = true;
            }
        });
    }
    if (!hasTheory) theoryContainer.innerHTML = '<span style="color: var(--text-muted); font-size: 0.9rem;">Нет файлов теории</span>';

    let hasHw = false;
    if (state.currentCourseData?.hw_links && Array.isArray(state.currentCourseData.hw_links)) {
        state.currentCourseData.hw_links.forEach(link => {
            if (link.url) {
                hwContainer.appendChild(createSafeLinkElement(link.url, link.title || 'Файл ДЗ', 'file-text'));
                hasHw = true;
            }
        });
    }
    if (state.currentProgressData?.personal_hw_links && Array.isArray(state.currentProgressData.personal_hw_links)) {
        state.currentProgressData.personal_hw_links.forEach(link => {
            if (link.url) {
                hwContainer.appendChild(createSafeLinkElement(link.url, link.title || 'ДЗ', 'file-text'));
                hasHw = true;
            }
        });
    }
    if (!hasHw) hwContainer.innerHTML = '<span style="color: var(--text-muted); font-size: 0.9rem;">Нет файлов домашнего задания</span>';

    let hasRef = false;
    if (state.currentCourseData?.reference_links && Array.isArray(state.currentCourseData.reference_links)) {
        state.currentCourseData.reference_links.forEach(link => {
            if (link.url) {
                refContainer.appendChild(createSafeLinkElement(link.url, link.title || 'Справочник', 'external-link'));
                hasRef = true;
            }
        });
    }
    if (state.currentProgressData?.personal_reference_links && Array.isArray(state.currentProgressData.personal_reference_links)) {
        state.currentProgressData.personal_reference_links.forEach(link => {
            if (link.url) {
                refContainer.appendChild(createSafeLinkElement(link.url, link.title || 'Справочник', 'external-link'));
                hasRef = true;
            }
        });
    }
    if (!hasRef) refContainer.innerHTML = '<span style="color: var(--text-muted); font-size: 0.9rem;">Нет справочных материалов</span>';

    const finalLessonLink = state.currentProgressData?.personal_lesson_link || state.currentCourseData?.lesson_link;
    if (lessonLinkContainer) {
        lessonLinkContainer.innerHTML = '';
        if (finalLessonLink) {
            const a = document.createElement('a');
            a.href = finalLessonLink;
            a.target = '_blank';
            a.className = 'btn-primary';
            a.style.cssText = 'text-decoration: none; display: inline-flex; width: 100%; padding: 12px 18px; font-size: 0.98rem;';
            a.innerHTML = '<i data-lucide="play-circle" style="width: 19px; height: 19px;"></i> Присоединиться к уроку';
            lessonLinkContainer.appendChild(a);
        } else {
            lessonLinkContainer.innerHTML = '<span style="color: var(--text-muted); font-size: 0.9rem;">Ссылка на занятие пока не добавлена.</span>';
        }
    }

    if (window.lucide) window.lucide.createIcons();
}

export function renderTests() {
    const container = document.getElementById('dash-tests-container');
    if (!container) return;
    container.innerHTML = '';

    const hasPersonalTests = Array.isArray(state.currentProgressData?.personal_tests_list);
    const effectiveTests = hasPersonalTests
        ? state.currentProgressData.personal_tests_list
        : (state.currentCourseData?.tests_list || []);
    const results = (state.currentProgressData && state.currentProgressData.tests_results) ? state.currentProgressData.tests_results : {};

    const testBadge = document.getElementById('st-tile-badge-tests');
    const testMeta = document.getElementById('st-tile-meta-tests');
    if (testBadge && testMeta) {
        const activeTodo = effectiveTests.filter(t => t.status === 'active' && !hasTestScore(results[t.id])).length;
        const doneCount = effectiveTests.filter(t => hasTestScore(results[t.id])).length;
        if (effectiveTests.length === 0) {
            testBadge.textContent = '0';
            testMeta.textContent = 'Нет доступных тестов';
        } else {
            testBadge.textContent = activeTodo > 0 ? `${activeTodo} акт.` : `${doneCount}/${effectiveTests.length}`;
            testMeta.textContent = activeTodo > 0
                ? `Доступно к прохождению: ${activeTodo} • Пройдено: ${doneCount}`
                : `Пройдено ${doneCount} из ${effectiveTests.length}`;
        }
    }

    if (effectiveTests.length === 0) {
        container.innerHTML = '<div class="placeholder-text" style="grid-column: span 2;">Нет доступных тестов</div>';
        return;
    }

    effectiveTests.forEach(test => {
        const score = results[test.id];
        const hasScore = hasTestScore(score);
        const card = document.createElement('div');
        card.className = 'card test-card';

        let testUrl = test.url || '#';
        if (state.currentUserUid && testUrl !== '#') {
            const separator = testUrl.includes('?') ? '&' : '?';
            testUrl = `${testUrl}${separator}uid=${state.currentUserUid}&test_id=${test.id}`;
        }

        const safeTitle = escapeHtml(test.title || '');
        const detailsText = [test.limit, test.questions].filter(Boolean).map(escapeHtml).join('<br>');

        if (test.status === 'future') {
            card.style.opacity = '0.5';
            card.style.pointerEvents = 'none';
            card.innerHTML = `
                <div>
                    <h3 style="margin: 0 0 12px 0; font-size: 1.3rem;">${safeTitle}</h3>
                    <p style="font-size: 0.95rem; color: var(--text-muted); margin-bottom: 12px; line-height: 1.5;">${detailsText}</p>
                </div>
                <div style="margin-top: auto; color: var(--text-muted); font-weight: bold; font-size: 1rem; padding-top: 20px; border-top: 1px solid var(--border);">В перспективе</div>
            `;
        } else if (test.status === 'active') {
            if (hasScore) {
                card.style.opacity = '0.7';
                card.innerHTML = `
                    <div>
                        <h3 style="margin: 0 0 12px 0; font-size: 1.3rem;">${safeTitle}</h3>
                        <p style="font-size: 0.95rem; color: var(--text-muted); margin-bottom: 12px; line-height: 1.5;">${detailsText}</p>
                        <p style="font-size: 0.95rem; color: var(--text-muted);">Завершено</p>
                    </div>
                    <div style="margin-top: auto; color: var(--accent); font-weight: bold; font-size: 1.2rem; padding-top: 20px; border-top: 1px solid var(--border);">Результат: ${escapeHtml(score)}</div>
                `;
            } else {
                card.style.borderLeft = '5px solid var(--accent)';
                card.innerHTML = `
                    <div>
                        <h3 style="margin: 0 0 12px 0; font-size: 1.3rem;">${safeTitle}</h3>
                        <p style="font-size: 0.95rem; color: var(--text-muted); margin-bottom: 12px; line-height: 1.5;">${detailsText}</p>
                    </div>
                    <button class="start-test-btn" style="background: var(--text-main); color: var(--bg-main); border: none; padding: 14px 20px; border-radius: 6px; font-weight: 600; font-size: 1rem; cursor: pointer; width: 100%; margin-top: 20px;">Начать тест</button>
                `;
                card.querySelector('.start-test-btn').onclick = () => window.openTestOverlay(testUrl);
            }
        } else if (test.status === 'past') {
            card.style.opacity = '0.7';
            const displayScore = hasScore ? `Результат: ${escapeHtml(score)}` : 'Нет результата';
            const scoreColor = hasScore ? 'var(--text-main)' : 'var(--text-muted)';

            card.innerHTML = `
                <div>
                    <h3 style="margin: 0 0 12px 0; font-size: 1.3rem;">${safeTitle}</h3>
                    <p style="font-size: 0.95rem; color: var(--text-muted); margin-bottom: 12px; line-height: 1.5;">${detailsText}</p>
                    <p style="font-size: 0.95rem; color: var(--text-muted);">Завершено</p>
                </div>
                <div style="margin-top: auto; color: ${scoreColor}; font-weight: bold; font-size: 1.2rem; padding-top: 20px; border-top: 1px solid var(--border);">${displayScore}</div>
            `;
        }
        container.appendChild(card);
    });
}
