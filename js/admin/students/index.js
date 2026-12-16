import { db, doc, getDoc, setDoc, updateDoc, deleteField, arrayRemove } from '../../firebase-config.js?v=20261216a';
import { state } from '../../state.js?v=20261216a';
import { buildSkillTreeUrl, hasTestScore, escapeHtml, setAdminSubjectUI } from '../../ui.js?v=20261216a';
import { copyToClipboardWithFeedback, createLinkRow, createModalController, parsePreviewTarget } from '../../utils.js?v=20261216a';
import { renderCourseSelectOptions } from '../courses.js?v=20261216a';
import { getGlobalFlashcardsData, isAdminFlashcardsLoaded } from '../flashcards.js?v=20261216a';
import {
    studentAdmin,
    getEffectiveTestsList,
    getEffectiveCheckpointsList,
    getEffectiveAllowedFc
} from './store.js?v=20261216a';
import { updateEditorStudentHeader, fetchStudentsForAdmin, setupRosterEvents } from './roster.js?v=20261216a';
import { renderPendingHW, renderAdminArchiveLists, resetTopicForm, resetHwForm, setupArchiveEvents } from './archive.js?v=20261216a';
import {
    syncActiveCheckpointInputsToState,
    syncPersonalTestsFromDom,
    syncPersonalCheckpointsFromDom,
    renderStudentTestsPanel,
    renderStudentCheckpointsPanel,
    renderStudentFlashcardsPanel,
    setupOverridesEvents
} from './overrides.js?v=20261216a';

export function setupAdminStudents() {
    const persTheoryContainer = document.getElementById('admin-personal-theory-container');
    const persHwContainer = document.getElementById('admin-personal-hw-container');
    const persRefContainer = document.getElementById('admin-personal-ref-container');

    const sendTheoryToArchive = (title, url) => {
        const persTopic = document.getElementById('admin-pers-topic')?.value.trim() || '';
        const finalTitle = title || persTopic || studentAdmin.selectedCourseData?.topic_title || 'Конспект';
        resetTopicForm();
        document.getElementById('arch-t-title-input').value = finalTitle;
        document.getElementById('arch-t-url-input').value = url || '';
        studentAdmin.hooks.refreshArchiveLinkChips();
        studentAdmin.modal.open('topics');
        document.getElementById('arch-t-notes-input').focus();
    };

    const sendHwToArchive = (title, url) => {
        const persTopic = document.getElementById('admin-pers-topic')?.value.trim() || '';
        const baseTopic = persTopic || studentAdmin.selectedCourseData?.topic_title || '';
        const finalTitle = title || (baseTopic ? `ДЗ: ${baseTopic}` : 'Домашнее задание');
        resetHwForm();
        document.getElementById('arch-h-title-input').value = finalTitle;
        document.getElementById('arch-h-hwurl-input').value = url || '';
        studentAdmin.hooks.refreshArchiveLinkChips();
        studentAdmin.modal.open('hw');
        document.getElementById('arch-h-feedback-input').focus();
    };

    const addPersonalRow = (container, titleCls, urlCls, titleVal = '', urlVal = '', extraAction = null) => {
        createLinkRow(container, {
            titleCls,
            urlCls,
            titleVal,
            urlVal,
            extraAction,
            onRemove: () => { state.hasUnsavedAdminChanges = true; }
        });
    };

    const theoryArchiveAction = {
        label: 'В архив',
        title: 'Отправить этот конспект в «Пройденные темы»',
        icon: 'archive',
        onClick: (_row, title, url) => sendTheoryToArchive(title, url)
    };

    const hwArchiveAction = {
        label: 'В архив',
        title: 'Отправить это задание в «Архив ДЗ»',
        icon: 'archive',
        onClick: (_row, title, url) => sendHwToArchive(title, url)
    };

    // Встроенный просмотрщик фото и файлов (Split-View справа в модалке)
    const previewState = { urls: [], index: 0, labelPrefix: 'Файл' };
    const workspaceEl = document.getElementById('student-modal-workspace');
    const previewTitleEl = document.getElementById('preview-pane-title');
    const previewBodyEl = document.getElementById('preview-pane-body');
    const previewFooterEl = document.getElementById('preview-pane-footer');
    const previewPrevBtn = document.getElementById('preview-prev-btn');
    const previewNextBtn = document.getElementById('preview-next-btn');
    const previewOpenTabBtn = document.getElementById('preview-open-tab-btn');
    const previewCloseBtn = document.getElementById('preview-close-btn');

    function renderPreviewSlide() {
        const total = previewState.urls.length;
        if (!workspaceEl || total === 0) {
            closePreview();
            return;
        }
        const idx = Math.max(0, Math.min(previewState.index, total - 1));
        previewState.index = idx;
        const target = parsePreviewTarget(previewState.urls[idx]);
        if (!target) {
            closePreview();
            return;
        }

        if (previewTitleEl) {
            previewTitleEl.textContent = total > 1
                ? `${previewState.labelPrefix} ${idx + 1} из ${total}`
                : previewState.labelPrefix;
        }
        if (previewPrevBtn) previewPrevBtn.disabled = idx <= 0;
        if (previewNextBtn) previewNextBtn.disabled = idx >= total - 1;
        if (previewOpenTabBtn) previewOpenTabBtn.href = target.originalUrl;

        if (previewBodyEl) {
            previewBodyEl.innerHTML = '';
            if (target.kind === 'image') {
                const img = document.createElement('img');
                img.className = 'preview-zoom-img';
                img.src = target.src;
                img.alt = previewTitleEl ? previewTitleEl.textContent : 'Предпросмотр';
                img.title = 'Нажмите для увеличения / уменьшения';
                img.onclick = () => img.classList.toggle('zoomed');
                previewBodyEl.appendChild(img);
            } else {
                const frame = document.createElement('iframe');
                frame.src = target.src;
                frame.setAttribute('allow', 'autoplay');
                previewBodyEl.appendChild(frame);
            }
        }

        if (previewFooterEl) {
            previewFooterEl.innerHTML = '';
            if (total > 1) {
                previewFooterEl.classList.add('visible');
                previewState.urls.forEach((_, i) => {
                    const pill = document.createElement('button');
                    pill.type = 'button';
                    pill.className = `preview-page-pill${i === idx ? ' active' : ''}`;
                    pill.textContent = `${previewState.labelPrefix} ${i + 1}`;
                    pill.onclick = () => {
                        previewState.index = i;
                        renderPreviewSlide();
                    };
                    previewFooterEl.appendChild(pill);
                });
            } else {
                previewFooterEl.classList.remove('visible');
            }
        }
    }

    function openPreview(urls, startIdx = 0, labelPrefix = 'Файл') {
        const cleanUrls = (Array.isArray(urls) ? urls : [urls]).filter(Boolean);
        if (cleanUrls.length === 0 || !workspaceEl) return;
        previewState.urls = cleanUrls;
        previewState.index = startIdx;
        previewState.labelPrefix = labelPrefix || 'Файл';
        workspaceEl.classList.add('preview-open');
        renderPreviewSlide();
        if (window.lucide) window.lucide.createIcons({ root: document.getElementById('student-preview-pane') });
    }

    function closePreview() {
        if (workspaceEl) workspaceEl.classList.remove('preview-open');
        if (previewBodyEl) previewBodyEl.innerHTML = '';
        previewState.urls = [];
        previewState.index = 0;
    }

    if (previewPrevBtn) {
        previewPrevBtn.onclick = () => {
            if (previewState.index > 0) {
                previewState.index -= 1;
                renderPreviewSlide();
            }
        };
    }
    if (previewNextBtn) {
        previewNextBtn.onclick = () => {
            if (previewState.index < previewState.urls.length - 1) {
                previewState.index += 1;
                renderPreviewSlide();
            }
        };
    }
    if (previewCloseBtn) previewCloseBtn.onclick = closePreview;

    document.addEventListener('keydown', (e) => {
        if (!workspaceEl || !workspaceEl.classList.contains('preview-open')) return;
        const tag = (document.activeElement?.tagName || '').toUpperCase();
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        if (e.key === 'ArrowLeft' && previewState.index > 0) {
            e.preventDefault();
            previewState.index -= 1;
            renderPreviewSlide();
        } else if (e.key === 'ArrowRight' && previewState.index < previewState.urls.length - 1) {
            e.preventDefault();
            previewState.index += 1;
            renderPreviewSlide();
        }
    });

    function ensureSkillTreeLoaded() {
        const iframe = document.getElementById('admin-skilltree-frame');
        const linkDisplay = document.getElementById('admin-skilltree-link-display');
        const copyBtn = document.getElementById('btn-copy-skilltree');
        if (!iframe) return;

        const livePersTree = document.getElementById('admin-pers-skilltree')?.value.trim() || '';
        const rawUrl = livePersTree || studentAdmin.selectedCourseData?.skill_tree_url || '';
        studentAdmin.pendingSkillTreeUrl = (rawUrl && state.selectedStudentUid)
            ? buildSkillTreeUrl(rawUrl, state.selectedStudentUid, true)
            : '';

        if (studentAdmin.pendingSkillTreeUrl) {
            if (iframe.dataset.loadedUrl !== studentAdmin.pendingSkillTreeUrl) {
                iframe.src = studentAdmin.pendingSkillTreeUrl;
                iframe.dataset.loadedUrl = studentAdmin.pendingSkillTreeUrl;
            }
            if (linkDisplay) linkDisplay.textContent = `URL: ${studentAdmin.pendingSkillTreeUrl}`;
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
        const courseTopic = studentAdmin.selectedCourseData?.topic_title || '';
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
        const finalDeadline = persDeadline || studentAdmin.selectedCourseData?.hw_deadline || '';
        const countDomLinks = (container, cls) => {
            if (!container) return 0;
            let n = 0;
            container.querySelectorAll('.' + cls).forEach(el => { if (el.value.trim()) n++; });
            return n;
        };
        const theoryCount = countDomLinks(persTheoryContainer, 'pers-theory-url') + (studentAdmin.selectedCourseData?.theory_links?.length || 0);
        const hwFilesCount = countDomLinks(persHwContainer, 'pers-hw-url') + (studentAdmin.selectedCourseData?.hw_links?.length || 0);
        const refCount = countDomLinks(persRefContainer, 'pers-ref-url') + (studentAdmin.selectedCourseData?.reference_links?.length || 0);

        const lessonMetaEl = document.getElementById('cockpit-lesson-meta');
        if (lessonMetaEl) {
            const parts = [];
            if (finalDeadline) parts.push(`<span>Дедлайн: <strong style="color: var(--text-main);">${escapeHtml(finalDeadline)}</strong></span>`);
            parts.push(`<span>Теория: ${theoryCount} • ДЗ: ${hwFilesCount} • Справ.: ${refCount}</span>`);
            lessonMetaEl.innerHTML = parts.join('');
        }

        const persLink = document.getElementById('admin-pers-link')?.value.trim() || '';
        const courseLink = studentAdmin.selectedCourseData?.lesson_link?.trim() || '';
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
                linkSlot.innerHTML = '<span style="font-size: 0.84rem; color: var(--text-muted);">Ссылка на урок не добавлена</span>';
            }
        }

        // 2. Пройденные темы
        const topics = studentAdmin.archive.topics || [];
        const lastTopic = topics.length > 0 ? topics[topics.length - 1] : null;
        document.getElementById('tile-badge-topics').textContent = String(topics.length);
        document.getElementById('tile-meta-topics').textContent = lastTopic ? `Последняя: ${lastTopic.title || 'Без названия'}` : 'Архив тем пуст';
        document.getElementById('tile-sub-topics').textContent = lastTopic
            ? (lastTopic.material_url ? 'Есть ссылка на материалы' : 'Без ссылки на материалы')
            : 'Нажмите, чтобы открыть таблицу и добавить тему';

        // 3. Архив ДЗ
        const hws = studentAdmin.archive.hw || [];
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
        document.getElementById('tile-badge-checkpoints').textContent = studentAdmin.overrides.usePersonalCheckpoints
            ? `Индив. (${cps.length})`
            : (activeCps.length > 0 ? `${activeCps.length} акт.` : String(doneCps.length));
        document.getElementById('tile-meta-checkpoints').textContent = cps.length > 0
            ? `Активных: ${activeCps.length} • Завершено: ${doneCps.length}`
            : 'Нет контрольных точек';
        document.getElementById('tile-sub-checkpoints').textContent = activeCps.length > 0
            ? `На проверке: ${activeCps[0].title || 'Срез'}`
            : (studentAdmin.overrides.usePersonalCheckpoints ? 'Индивидуальный список срезов' : 'Наследуются из курса');

        // 5. Тесты
        const tests = getEffectiveTestsList();
        const completedTests = tests.filter(t => hasTestScore(studentAdmin.latestTestsResults[t.id])).length;
        document.getElementById('tile-badge-tests').textContent = tests.length > 0 ? `${completedTests}/${tests.length}` : '0';
        document.getElementById('tile-meta-tests').textContent = tests.length > 0
            ? `Пройдено ${completedTests} из ${tests.length}`
            : 'Нет тестов';
        document.getElementById('tile-sub-tests').textContent = studentAdmin.overrides.usePersonalTests
            ? 'Индивидуальный список тестов'
            : 'Наследуются из курса';

        // 6. Флэш-карточки
        const fcBadge = document.getElementById('tile-badge-flashcards');
        const fcMeta = document.getElementById('tile-meta-flashcards');
        const fcSub = document.getElementById('tile-sub-flashcards');
        if (fcBadge && fcMeta && fcSub) {
            fcBadge.textContent = studentAdmin.overrides.usePersonalFc ? 'Индивид.' : 'Из курса';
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
            fcSub.textContent = studentAdmin.overrides.usePersonalFc
                ? 'Персональный доступ настроен'
                : 'Наследуются из базового курса';
        }

        // 7. Древо навыков
        const persTree = document.getElementById('admin-pers-skilltree')?.value.trim() || '';
        const courseTree = studentAdmin.selectedCourseData?.skill_tree_url || '';
        const finalTree = persTree || courseTree;
        document.getElementById('tile-badge-skilltree').textContent = persTree ? 'Индивид.' : (courseTree ? 'Из курса' : 'Нет');
        document.getElementById('tile-meta-skilltree').textContent = finalTree ? 'Назначено — открыть во весь экран' : 'Древо навыков не назначено';
        document.getElementById('tile-sub-skilltree').textContent = finalTree || 'Укажите URL в «Текущем занятии» или в курсе';

        // 8. Настройки и курс
        document.getElementById('tile-badge-settings').textContent = isInd ? 'Индивид.' : 'Курс';
        document.getElementById('tile-meta-settings').textContent = courseId ? `Курс: ${courseId}` : 'Курс не назначен';
        const persStart = document.getElementById('admin-pers-start-date')?.value || '';
        const persEnd = document.getElementById('admin-pers-end-date')?.value || '';
        const effStart = persStart || studentAdmin.selectedCourseData?.start_date || '';
        const effEnd = persEnd || studentAdmin.selectedCourseData?.end_date || '';
        const datesInfo = (effStart && effEnd)
            ? `Прогресс: ${effStart} — ${effEnd}${(persStart || persEnd) ? ' (индив.)' : ''}`
            : 'Смена курса, индивидуальные даты прогресс-бара и режим обучения';
        document.getElementById('tile-sub-settings').textContent = datesInfo;
    }

    async function renderAdminStudentEditor() {
        state.hasUnsavedAdminChanges = false;
        resetTopicForm();
        resetHwForm();

        document.getElementById('admin-subject-label').textContent = state.adminCurrentSubject === 'physics' ? 'Физика' : 'Математика';

        const courseId = state.adminCurrentSubject === 'physics'
            ? (state.adminRawUserData.physics_course_id || state.adminRawUserData.course_id || '')
            : (state.adminRawUserData.math_course_id || '');

        const isInd = state.adminRawUserData.is_individual === true;
        document.getElementById('admin-change-student-ind').checked = isInd;
        document.getElementById('current-student-course-display').innerHTML = escapeHtml(courseId || 'Не назначен')
            + (isInd ? ' <span class="tag green" style="font-size: 0.7rem; margin-left: 8px;">Индивидуально</span>' : '');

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
        studentAdmin.selectedCourseData = courseData;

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
        studentAdmin.archive.checkpoints_results = { ...(progressData.checkpoints_results || {}) };
        studentAdmin.archive.dirtyCheckpoints = new Set();
        studentAdmin.archive.isLegacyPhysics = isLegacyPhysicsDoc;

        document.getElementById('admin-pers-topic').value = progressData.personal_topic_title || '';
        document.getElementById('admin-pers-deadline').value = progressData.personal_hw_deadline || '';
        document.getElementById('admin-pers-link').value = progressData.personal_lesson_link || '';
        document.getElementById('admin-pers-skilltree').value = progressData.personal_skill_tree_url || '';
        document.getElementById('admin-pers-start-date').value = progressData.personal_start_date || '';
        document.getElementById('admin-pers-end-date').value = progressData.personal_end_date || '';

        const hasPersTests = Array.isArray(progressData.personal_tests_list);
        const hasPersCps = Array.isArray(progressData.personal_checkpoints_list);
        const hasPersFc = typeof progressData.personal_allowed_flashcards === 'string';
        studentAdmin.overrides = {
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
            studentAdmin.pendingSkillTreeUrl = finalUrl;
            linkDisplay.textContent = `URL: ${finalUrl}`;
            copyBtn.style.display = 'inline-flex';
            if (studentAdmin.modal && studentAdmin.modal.getActivePanel() === 'skilltree') {
                ensureSkillTreeLoaded();
            } else {
                iframe.parentElement.style.display = 'flex';
            }
        } else {
            studentAdmin.pendingSkillTreeUrl = '';
            if (iframe.dataset.loadedUrl) {
                iframe.src = '';
                delete iframe.dataset.loadedUrl;
            }
            linkDisplay.textContent = 'Древо навыков не назначено';
            iframe.parentElement.style.display = 'none';
            copyBtn.style.display = 'none';
        }

        studentAdmin.latestTestsResults = { ...(progressData.tests_results || {}) };
        renderStudentTestsPanel();

        persTheoryContainer.innerHTML = '';
        persHwContainer.innerHTML = '';
        persRefContainer.innerHTML = '';
        (progressData.personal_theory_links || []).forEach(l => addPersonalRow(persTheoryContainer, 'pers-theory-title', 'pers-theory-url', l.title, l.url, theoryArchiveAction));
        (progressData.personal_hw_links || []).forEach(l => addPersonalRow(persHwContainer, 'pers-hw-title', 'pers-hw-url', l.title, l.url, hwArchiveAction));
        (progressData.personal_reference_links || []).forEach(l => addPersonalRow(persRefContainer, 'pers-ref-title', 'pers-ref-url', l.title, l.url));

        renderStudentCheckpointsPanel();
        renderStudentFlashcardsPanel();

        studentAdmin.archive.pending_hw = progressDataAll.pending_hw || [];
        studentAdmin.archive.removed_pending_hw = [];
        renderPendingHW(studentAdmin.archive.pending_hw);

        studentAdmin.archive.topics = progressData.archive_topics || [];
        studentAdmin.archive.hw = progressData.archive_hw || [];

        renderAdminArchiveLists();
        updateCockpitSummaries();

        if (window.lucide) window.lucide.createIcons();
        document.getElementById('admin-student-editor').style.display = 'flex';
    }

    // Модальный контроллер полноэкранного оверлея ученика
    studentAdmin.modal = createModalController({
        overlayId: 'student-panel-overlay',
        tabSelector: '.student-modal-tab',
        panelSelector: '.student-modal-panel',
        closeBtnId: 'student-modal-close-btn',
        ignoreEscapeWhen: () => {
            const cModal = document.getElementById('create-student-modal');
            return Boolean(cModal && cModal.classList.contains('active'));
        },
        onOpen: (panelName) => {
            const nameEl = document.getElementById('student-modal-student-name');
            const subjPill = document.getElementById('student-modal-subject-pill');
            if (nameEl) nameEl.textContent = state.adminRawUserData?.name || 'Ученик';
            if (subjPill) {
                const isMath = state.adminCurrentSubject === 'math';
                subjPill.textContent = isMath ? 'Математика' : 'Физика';
                subjPill.className = `tag ${isMath ? 'green' : 'blue'}`;
                subjPill.style.cssText = 'font-size: 0.72rem; padding: 3px 9px;';
            }
            if (panelName === 'skilltree') {
                closePreview();
                ensureSkillTreeLoaded();
            }
        },
        onClose: () => {
            closePreview();
            syncActiveCheckpointInputsToState();
            syncPersonalTestsFromDom();
            syncPersonalCheckpointsFromDom();
            updateCockpitSummaries();
        }
    });

    // Регистрация общих хуков для дочерних модулей (roster / archive / overrides)
    studentAdmin.hooks.updateCockpitSummaries = updateCockpitSummaries;
    studentAdmin.hooks.openStudentPanel = (panelName) => studentAdmin.modal.open(panelName);
    studentAdmin.hooks.closeStudentPanel = () => studentAdmin.modal.close();
    studentAdmin.hooks.fetchStudentsForAdmin = fetchStudentsForAdmin;
    studentAdmin.hooks.renderAdminStudentEditor = renderAdminStudentEditor;
    studentAdmin.hooks.openPreview = openPreview;
    studentAdmin.hooks.closePreview = closePreview;

    document.getElementById('btn-copy-skilltree').onclick = () => {
        copyToClipboardWithFeedback(
            studentAdmin.pendingSkillTreeUrl,
            document.getElementById('btn-copy-skilltree'),
            '<i data-lucide="check" style="width: 16px; height: 16px; color: var(--accent);"></i>'
        );
    };

    document.querySelectorAll('.cockpit-open-panel').forEach(el => {
        el.onclick = (e) => {
            e.preventDefault();
            studentAdmin.modal.open(el.dataset.panel);
        };
    });

    document.getElementById('btn-cockpit-archive-now').onclick = (e) => {
        e.preventDefault();
        document.getElementById('btn-quick-archive-topic').click();
        studentAdmin.modal.open('topics');
        document.getElementById('arch-t-notes-input').focus();
    };

    document.getElementById('btn-admin-add-lesson-link').onclick = (e) => {
        e.preventDefault();
        studentAdmin.modal.open('lesson');
        document.getElementById('admin-pers-link').focus();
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

    document.querySelectorAll('.admin-subject-tab').forEach(btn => {
        btn.onclick = async (e) => {
            if (state.hasUnsavedAdminChanges && state.triggerAdminAutoSave) {
                await state.triggerAdminAutoSave();
            }
            studentAdmin.modal.close();
            const target = e.target.closest('.admin-subject-tab');
            if (!target) return;
            setAdminSubjectUI(target.dataset.subject);
            if (state.selectedStudentUid) renderAdminStudentEditor();
        };
    });

    document.getElementById('btn-change-student-course').onclick = async (e) => {
        e.preventDefault();
        if (!state.selectedStudentUid) return;

        const btn = e.target;
        const status = document.getElementById('change-course-status');
        const newCourseId = document.getElementById('admin-change-student-course').value;
        const isInd = document.getElementById('admin-change-student-ind').checked;

        btn.disabled = true;
        status.textContent = 'Сохранение...';
        status.style.color = 'var(--text-muted)';

        try {
            const updateField = state.adminCurrentSubject === 'physics' ? 'physics_course_id' : 'math_course_id';
            const payload = { [updateField]: newCourseId, is_individual: isInd };
            if (state.adminCurrentSubject === 'physics') payload.course_id = newCourseId;

            await updateDoc(doc(db, 'users', state.selectedStudentUid), payload);

            status.textContent = 'Настройки применены!';
            status.style.color = 'var(--accent)';

            state.adminRawUserData.is_individual = isInd;
            state.adminRawUserData[updateField] = newCourseId;
            if (state.adminCurrentSubject === 'physics') state.adminRawUserData.course_id = newCourseId;

            await fetchStudentsForAdmin();
            updateEditorStudentHeader();
            renderAdminStudentEditor();
            setTimeout(() => { status.textContent = ''; }, 3000);
        } catch (error) {
            console.error(error);
            status.textContent = 'Ошибка при сохранении.';
            status.style.color = 'var(--error)';
        } finally {
            btn.disabled = false;
        }
    };

    document.getElementById('admin-add-personal-theory').onclick = (e) => { e.preventDefault(); addPersonalRow(persTheoryContainer, 'pers-theory-title', 'pers-theory-url', '', '', theoryArchiveAction); state.hasUnsavedAdminChanges = true; };
    document.getElementById('admin-add-personal-hw').onclick = (e) => { e.preventDefault(); addPersonalRow(persHwContainer, 'pers-hw-title', 'pers-hw-url', '', '', hwArchiveAction); state.hasUnsavedAdminChanges = true; };
    document.getElementById('admin-add-personal-ref').onclick = (e) => { e.preventDefault(); addPersonalRow(persRefContainer, 'pers-ref-title', 'pers-ref-url'); state.hasUnsavedAdminChanges = true; };

    document.getElementById('admin-save-progress').onclick = async () => {
        const btn = document.getElementById('admin-save-progress');
        if (!state.selectedStudentUid) return;
        btn.disabled = true;
        btn.textContent = 'Сохранение...';
        const status = document.getElementById('admin-progress-status');
        status.textContent = '';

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
        const nextCheckpoints = { ...(studentAdmin.archive.checkpoints_results || {}) };
        studentAdmin.archive.dirtyCheckpoints.forEach(id => {
            cpUpdates[id] = nextCheckpoints[id] ? nextCheckpoints[id] : deleteField();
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
            archive_topics: studentAdmin.archive.topics,
            archive_hw: studentAdmin.archive.hw
        };

        if (studentAdmin.overrides.usePersonalTests) {
            subjectPayload.personal_tests_list = studentAdmin.overrides.tests.filter(t => t.title);
        } else if (studentAdmin.overrides.hadPersonalTests) {
            subjectPayload.personal_tests_list = deleteField();
        }

        if (studentAdmin.overrides.usePersonalCheckpoints) {
            subjectPayload.personal_checkpoints_list = studentAdmin.overrides.checkpoints.filter(c => c.title);
        } else if (studentAdmin.overrides.hadPersonalCheckpoints) {
            subjectPayload.personal_checkpoints_list = deleteField();
        }

        if (studentAdmin.overrides.usePersonalFc) {
            subjectPayload.personal_allowed_flashcards = studentAdmin.overrides.allowedFc;
        } else if (studentAdmin.overrides.hadPersonalFc) {
            subjectPayload.personal_allowed_flashcards = deleteField();
        }

        if (studentAdmin.archive.isLegacyPhysics && Object.keys(nextCheckpoints).length > 0) {
            subjectPayload.checkpoints_results = nextCheckpoints;
        } else if (Object.keys(cpUpdates).length > 0) {
            subjectPayload.checkpoints_results = cpUpdates;
        }

        const progressPayload = {
            [state.adminCurrentSubject]: subjectPayload
        };
        if (studentAdmin.archive.removed_pending_hw.length > 0) {
            progressPayload.pending_hw = arrayRemove(...studentAdmin.archive.removed_pending_hw);
        }

        try {
            const hadRemovedPending = studentAdmin.archive.removed_pending_hw.length > 0;
            await setDoc(doc(db, 'students_progress', state.selectedStudentUid), progressPayload, { merge: true });
            studentAdmin.archive.removed_pending_hw = [];
            studentAdmin.archive.checkpoints_results = nextCheckpoints;
            studentAdmin.archive.dirtyCheckpoints = new Set();
            studentAdmin.archive.isLegacyPhysics = false;
            studentAdmin.overrides.hadPersonalTests = studentAdmin.overrides.usePersonalTests;
            studentAdmin.overrides.hadPersonalCheckpoints = studentAdmin.overrides.usePersonalCheckpoints;
            studentAdmin.overrides.hadPersonalFc = studentAdmin.overrides.usePersonalFc;
            status.textContent = 'Успешно сохранено!';
            state.hasUnsavedAdminChanges = false;
            updateCockpitSummaries();
            if (hadRemovedPending) fetchStudentsForAdmin();
            setTimeout(() => { status.textContent = ''; }, 3000);
        } catch (error) {
            console.error(error);
            status.textContent = 'Ошибка при сохранении.';
        } finally {
            btn.disabled = false;
            btn.textContent = 'Сохранить прогресс';
        }
    };

    setupRosterEvents();
    setupArchiveEvents(persTheoryContainer, persHwContainer);
    setupOverridesEvents();
    fetchStudentsForAdmin();
}
