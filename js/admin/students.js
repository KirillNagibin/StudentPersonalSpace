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
} from '../firebase-config.js';
import { state } from '../state.js';
import { buildSkillTreeUrl, hasTestScore, escapeHtml, setAdminSubjectUI } from '../ui.js';
import { renderCourseSelectOptions } from './courses.js';

export function setupAdminStudents() {
    const studentSelector = document.getElementById('admin-student-selector');
    const persTheoryContainer = document.getElementById('admin-personal-theory-container');
    const persHwContainer = document.getElementById('admin-personal-hw-container');
    const persRefContainer = document.getElementById('admin-personal-ref-container');

    let adminArchiveState = { topics: [], hw: [], pending_hw: [], removed_pending_hw: [], checkpoints_results: {}, isLegacyPhysics: false };
    let adminArchiveEditState = { topic: -1, hw: -1, pendingHw: null };
    let adminSelectedCourseData = null;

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

    async function fetchStudentsForAdmin() {
        try {
            const [usersSnap, progressSnap] = await Promise.all([
                getDocs(query(collection(db, "users"))),
                getDocs(collection(db, "students_progress"))
            ]);

            const pendingCounts = {};
            progressSnap.forEach((docSnap) => {
                const pList = docSnap.data()?.pending_hw;
                if (Array.isArray(pList) && pList.length > 0) {
                    pendingCounts[docSnap.id] = pList.length;
                }
            });

            const currentSelection = studentSelector.value;
            studentSelector.innerHTML = '<option value="">-- Выберите ученика --</option>';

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
        } catch (error) {
            console.error("Ошибка загрузки учеников:", error);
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

                adminArchiveEditState.hw = -1;
                adminArchiveEditState.pendingHw = item.id;
                document.getElementById('btn-add-arch-hw').innerText = 'Добавить';

                document.getElementById('arch-h-title-input').value = `ДЗ: ${item.topic}`;
                document.getElementById('arch-h-hwurl-input').value = '';
                document.getElementById('arch-h-solurl-input').value = (item.file_urls || []).join('\n');
                document.getElementById('arch-h-feedback-input').value = '';

                const headers = document.querySelectorAll('.accordion-header span');
                headers.forEach(h => {
                    if (h.textContent.includes("Архив и Контрольные точки") && !h.parentElement.classList.contains('open')) {
                        h.parentElement.click();
                    }
                });

                document.getElementById('arch-h-feedback-input').focus();
                state.hasUnsavedAdminChanges = true;
            };
        });
    }

    function renderAdminArchiveLists() {
        const detailsT = document.getElementById('details-arch-topics');
        const tList = document.getElementById('admin-arch-topics-list');
        detailsT.style.display = adminArchiveState.topics.length > 0 ? 'block' : 'none';
        tList.innerHTML = '';

        const reversedTopics = adminArchiveState.topics.map((item, index) => ({ item, index })).reverse();

        reversedTopics.forEach((obj) => {
            const t = obj.item;
            const originalIndex = obj.index;
            const row = document.createElement('div');
            row.style.cssText = 'display: flex; justify-content: space-between; align-items: center; padding: 12px; background: var(--bg-hover); border-radius: 6px; border: 1px solid var(--border);';
            row.innerHTML = `
                <div style="flex: 1; font-size: 0.9rem;">
                    <strong style="color: var(--text-main); font-size: 1rem;">${escapeHtml(t.title)}</strong>
                    <div style="color: var(--text-muted); margin-top: 4px;">URL: ${t.material_url ? 'Да' : 'Нет'}</div>
                    <div style="color: var(--text-muted); margin-top: 4px; white-space: pre-wrap; line-height: 1.4;">Заметки: ${escapeHtml(t.notes || '—')}</div>
                </div>
                <div style="display: flex; gap: 8px;">
                    <button class="btn-secondary edit-t-btn" data-index="${originalIndex}" style="padding: 6px 12px; font-size: 0.85rem;">Изменить</button>
                    <button class="btn-secondary del-t-btn" data-index="${originalIndex}" style="padding: 6px 12px; font-size: 0.85rem; color: var(--error); border-color: var(--border);">Удалить</button>
                </div>
            `;
            tList.appendChild(row);
        });

        tList.querySelectorAll('.del-t-btn').forEach(btn => btn.onclick = (e) => {
            adminArchiveState.topics.splice(e.target.dataset.index, 1);
            adminArchiveEditState.topic = -1;
            state.hasUnsavedAdminChanges = true;
            document.getElementById('btn-add-arch-topic').innerText = 'Добавить';
            document.getElementById('arch-t-title-input').value = '';
            document.getElementById('arch-t-url-input').value = '';
            document.getElementById('arch-t-notes-input').value = '';
            renderAdminArchiveLists();
        });
        tList.querySelectorAll('.edit-t-btn').forEach(btn => btn.onclick = (e) => {
            const idx = parseInt(e.target.dataset.index);
            const item = adminArchiveState.topics[idx];
            document.getElementById('arch-t-title-input').value = item.title;
            document.getElementById('arch-t-url-input').value = item.material_url || '';
            document.getElementById('arch-t-notes-input').value = item.notes || '';
            adminArchiveEditState.topic = idx;
            document.getElementById('btn-add-arch-topic').innerText = 'Сохранить';
        });

        const detailsH = document.getElementById('details-arch-hw');
        const hList = document.getElementById('admin-arch-hw-list');
        detailsH.style.display = adminArchiveState.hw.length > 0 ? 'block' : 'none';
        hList.innerHTML = '';

        const reversedHw = adminArchiveState.hw.map((item, index) => ({ item, index })).reverse();

        reversedHw.forEach((obj) => {
            const h = obj.item;
            const originalIndex = obj.index;
            const row = document.createElement('div');
            row.style.cssText = 'display: flex; justify-content: space-between; align-items: center; padding: 12px; background: var(--bg-hover); border-radius: 6px; border: 1px solid var(--border);';
            row.innerHTML = `
                <div style="flex: 1; font-size: 0.9rem;">
                    <strong style="color: var(--text-main); font-size: 1rem;">${escapeHtml(h.hw_title)}</strong>
                    <div style="color: var(--text-muted); margin-top: 4px; white-space: pre-wrap; line-height: 1.4;">Оценка: ${escapeHtml(h.feedback || '—')}</div>
                </div>
                <div style="display: flex; gap: 8px;">
                    <button class="btn-secondary edit-h-btn" data-index="${originalIndex}" style="padding: 6px 12px; font-size: 0.85rem;">Изменить</button>
                    <button class="btn-secondary del-h-btn" data-index="${originalIndex}" style="padding: 6px 12px; font-size: 0.85rem; color: var(--error); border-color: var(--border);">Удалить</button>
                </div>
            `;
            hList.appendChild(row);
        });

        hList.querySelectorAll('.del-h-btn').forEach(btn => btn.onclick = (e) => {
            adminArchiveState.hw.splice(e.target.dataset.index, 1);
            adminArchiveEditState.hw = -1;
            state.hasUnsavedAdminChanges = true;
            document.getElementById('btn-add-arch-hw').innerText = 'Добавить';
            document.getElementById('arch-h-title-input').value = '';
            document.getElementById('arch-h-hwurl-input').value = '';
            document.getElementById('arch-h-solurl-input').value = '';
            document.getElementById('arch-h-feedback-input').value = '';
            renderAdminArchiveLists();
        });
        hList.querySelectorAll('.edit-h-btn').forEach(btn => btn.onclick = (e) => {
            const idx = parseInt(e.target.dataset.index);
            const item = adminArchiveState.hw[idx];
            document.getElementById('arch-h-title-input').value = item.hw_title;
            document.getElementById('arch-h-hwurl-input').value = item.hw_url || '';
            document.getElementById('arch-h-solurl-input').value = item.student_hw_url || '';
            document.getElementById('arch-h-feedback-input').value = item.feedback || '';
            adminArchiveEditState.hw = idx;
            adminArchiveEditState.pendingHw = null;
            document.getElementById('btn-add-arch-hw').innerText = 'Сохранить';
        });
    }

    async function renderAdminStudentEditor() {
        state.hasUnsavedAdminChanges = false;
        adminArchiveEditState = { topic: -1, hw: -1, pendingHw: null };
        document.getElementById('btn-add-arch-topic').innerText = 'Добавить';
        document.getElementById('btn-add-arch-hw').innerText = 'Добавить';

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
        adminArchiveState.isLegacyPhysics = isLegacyPhysicsDoc;

        document.getElementById('admin-pers-topic').value = progressData.personal_topic_title || '';
        document.getElementById('admin-pers-deadline').value = progressData.personal_hw_deadline || '';
        document.getElementById('admin-pers-link').value = progressData.personal_lesson_link || '';
        document.getElementById('admin-pers-skilltree').value = progressData.personal_skill_tree_url || '';

        const treeUrl = progressData.personal_skill_tree_url || courseData?.skill_tree_url || '';
        const iframe = document.getElementById('admin-skilltree-frame');
        const linkDisplay = document.getElementById('admin-skilltree-link-display');
        const copyBtn = document.getElementById('btn-copy-skilltree');

        if (treeUrl && treeUrl.trim()) {
            const finalUrl = buildSkillTreeUrl(treeUrl, state.selectedStudentUid, true);
            if (iframe.dataset.loadedUrl !== finalUrl) {
                iframe.src = finalUrl;
                iframe.dataset.loadedUrl = finalUrl;
            }
            linkDisplay.textContent = `URL: ${finalUrl}`;
            iframe.parentElement.style.display = 'block';
            copyBtn.style.display = 'inline-flex';

            copyBtn.onclick = () => {
                try {
                    navigator.clipboard.writeText(finalUrl);
                    const oldHtml = copyBtn.innerHTML;
                    copyBtn.innerHTML = '<i data-lucide="check" style="width: 16px; height: 16px; color: var(--accent);"></i>';
                    if (window.lucide) window.lucide.createIcons();
                    setTimeout(() => { copyBtn.innerHTML = oldHtml; if (window.lucide) window.lucide.createIcons(); }, 2000);
                } catch (err) {
                    const textArea = document.createElement("textarea");
                    textArea.value = finalUrl;
                    document.body.appendChild(textArea);
                    textArea.select();
                    document.execCommand("copy");
                    document.body.removeChild(textArea);
                    const oldHtml = copyBtn.innerHTML;
                    copyBtn.innerHTML = '<i data-lucide="check" style="width: 16px; height: 16px; color: var(--accent);"></i>';
                    if (window.lucide) window.lucide.createIcons();
                    setTimeout(() => { copyBtn.innerHTML = oldHtml; if (window.lucide) window.lucide.createIcons(); }, 2000);
                }
            };
        } else {
            if (iframe.dataset.loadedUrl) {
                iframe.src = '';
                delete iframe.dataset.loadedUrl;
            }
            linkDisplay.textContent = 'Древо навыков не назначено';
            iframe.parentElement.style.display = 'none';
            copyBtn.style.display = 'none';
        }

        const adminTestsContainerList = document.getElementById('admin-student-tests-container');
        adminTestsContainerList.innerHTML = '';
        const results = progressData.tests_results || {};

        if (courseData && courseData.tests_list && courseData.tests_list.length > 0) {
            courseData.tests_list.forEach(test => {
                const score = results[test.id];
                const hasScore = hasTestScore(score);
                const displayScore = hasScore ? score : 'Нет результата';

                const row = document.createElement('div');
                row.className = 'form-row';
                row.style.alignItems = 'center';
                row.style.padding = '12px 0';
                row.style.borderBottom = '1px solid var(--border)';

                let resetBtnHtml = '';
                if (hasScore) {
                    resetBtnHtml = `<button class="btn-secondary admin-reset-test-btn" data-testid="${escapeHtml(test.id)}" style="padding: 4px 10px; font-size: 0.8rem; border-color: var(--error); color: var(--error); margin-left: 12px; transition: all 0.2s;">Сбросить</button>`;
                }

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
                adminTestsContainerList.appendChild(row);
            });
            if (adminTestsContainerList.lastElementChild) { adminTestsContainerList.lastElementChild.style.borderBottom = 'none'; }

            adminTestsContainerList.querySelectorAll('.admin-reset-test-btn').forEach(btn => {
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
                            btn.parentElement.innerHTML = '<span style="color: var(--text-muted); font-size: 0.9rem;">Сброшено.</span>';
                            state.hasUnsavedAdminChanges = true;
                        } catch (err) { console.error(err); }
                    } else {
                        btn.dataset.confirm = 'true';
                        btn.innerText = 'Точно?';
                        btn.style.backgroundColor = 'var(--error)';
                        btn.style.color = '#fff';
                        setTimeout(() => {
                            if (btn && btn.parentElement) {
                                btn.dataset.confirm = 'false';
                                btn.innerText = 'Сбросить';
                                btn.style.background = 'transparent';
                                btn.style.color = 'var(--error)';
                            }
                        }, 3000);
                    }
                };
            });
        } else {
            adminTestsContainerList.innerHTML = '<span style="color: var(--text-muted);">В курсе ученика нет тестов.</span>';
        }

        persTheoryContainer.innerHTML = '';
        persHwContainer.innerHTML = '';
        persRefContainer.innerHTML = '';
        (progressData.personal_theory_links || []).forEach(l => createPersonalLinkRow(persTheoryContainer, 'pers-theory-title', 'pers-theory-url', l.title, l.url));
        (progressData.personal_hw_links || []).forEach(l => createPersonalLinkRow(persHwContainer, 'pers-hw-title', 'pers-hw-url', l.title, l.url));
        (progressData.personal_reference_links || []).forEach(l => createPersonalLinkRow(persRefContainer, 'pers-ref-title', 'pers-ref-url', l.title, l.url));

        const adminCheckpointsContainer = document.getElementById('admin-student-checkpoints-list');
        adminCheckpointsContainer.innerHTML = '';
        if (courseData && courseData.checkpoints_list && courseData.checkpoints_list.length > 0) {
            let hasActive = false;
            courseData.checkpoints_list.forEach(cp => {
                if (cp.status !== 'yellow') return;
                hasActive = true;

                const res = progressData.checkpoints_results?.[cp.id] || { student_hw_url: '', feedback: '' };
                const row = document.createElement('div');
                row.className = 'form-row cp-result-row';
                row.style.marginBottom = '16px';
                row.style.borderBottom = '1px solid var(--border)';
                row.style.paddingBottom = '16px';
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
                titleEl.textContent = cp.title || '';
                titleEl.insertAdjacentHTML('beforeend', ` <span class="tag ${cp.status}" style="font-size: 0.7rem; margin-left: 8px;">Активно</span>`);
                row.querySelector('.cp-solurl').value = res.student_hw_url || '';
                row.querySelector('.cp-feedback').value = res.feedback || '';
                adminCheckpointsContainer.appendChild(row);
            });

            if (!hasActive) {
                adminCheckpointsContainer.innerHTML = '<span style="color: var(--text-muted);">Нет активных контрольных точек для проверки.</span>';
            }
        } else {
            adminCheckpointsContainer.innerHTML = '<span style="color: var(--text-muted);">В курсе нет контрольных точек.</span>';
        }

        adminArchiveState.pending_hw = progressDataAll.pending_hw || [];
        adminArchiveState.removed_pending_hw = [];
        renderPendingHW(adminArchiveState.pending_hw);

        adminArchiveState.topics = progressData.archive_topics || [];
        adminArchiveState.hw = progressData.archive_hw || [];

        document.getElementById('arch-t-title-input').value = '';
        document.getElementById('arch-t-url-input').value = '';
        document.getElementById('arch-t-notes-input').value = '';
        document.getElementById('arch-h-title-input').value = '';
        document.getElementById('arch-h-hwurl-input').value = '';
        document.getElementById('arch-h-solurl-input').value = '';
        document.getElementById('arch-h-feedback-input').value = '';

        renderAdminArchiveLists();

        if (window.lucide) window.lucide.createIcons();
        document.getElementById('admin-student-editor').style.display = 'flex';
    }

    document.querySelectorAll('.admin-subject-tab').forEach(btn => {
        btn.onclick = async (e) => {
            if (state.hasUnsavedAdminChanges && state.triggerAdminAutoSave) {
                await state.triggerAdminAutoSave();
            }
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
            setTimeout(() => { status.textContent = ""; }, 3000);
        } catch (err) {
            status.textContent = "Ошибка: " + err.message;
            status.style.color = "var(--error)";
        } finally {
            btn.disabled = false;
            btn.textContent = "Создать ученика";
        }
    };

    studentSelector.onchange = async (e) => {
        if (state.hasUnsavedAdminChanges && state.triggerAdminAutoSave) {
            await state.triggerAdminAutoSave();
        }

        state.selectedStudentUid = e.target.value;
        const editor = document.getElementById('admin-student-editor');

        if (!state.selectedStudentUid) { editor.style.display = 'none'; return; }
        state.hasUnsavedAdminChanges = false;

        const userDoc = await getDoc(doc(db, 'users', state.selectedStudentUid));
        state.adminRawUserData = userDoc.exists() ? userDoc.data() : {};

        // Умный выбор предмета для редактора ученика
        const hasPhys = Boolean(state.adminRawUserData.physics_course_id || state.adminRawUserData.course_id);
        const hasMath = Boolean(state.adminRawUserData.math_course_id);
        const smartSubject = (!hasPhys && hasMath) ? 'math' : 'physics';
        setAdminSubjectUI(smartSubject);

        renderAdminStudentEditor();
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

        document.getElementById('arch-h-title-input').value = '';
        document.getElementById('arch-h-hwurl-input').value = '';
        document.getElementById('arch-h-solurl-input').value = '';
        document.getElementById('arch-h-feedback-input').value = '';
        state.hasUnsavedAdminChanges = true;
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
            adminArchiveEditState.topic = -1;
            document.getElementById('btn-add-arch-topic').innerText = 'Добавить';
        } else {
            adminArchiveState.topics.push({ title, material_url: url, notes });
        }

        document.getElementById('arch-t-title-input').value = '';
        document.getElementById('arch-t-url-input').value = '';
        document.getElementById('arch-t-notes-input').value = '';
        state.hasUnsavedAdminChanges = true;
        renderAdminArchiveLists();
    };

    document.getElementById('btn-quick-archive-topic').onclick = (e) => {
        e.preventDefault();
        const persTopic = document.getElementById('admin-pers-topic').value.trim();
        const title = persTopic || adminSelectedCourseData?.topic_title || '';
        const urls = [];
        if (adminSelectedCourseData?.theory_links) {
            urls.push(...adminSelectedCourseData.theory_links.map(l => typeof l === 'string' ? l : l.url));
        }
        document.getElementById('arch-t-title-input').value = title;
        document.getElementById('arch-t-url-input').value = urls.filter(Boolean).join(' ');
        document.getElementById('arch-t-notes-input').focus();
    };

    document.getElementById('btn-quick-archive-hw').onclick = (e) => {
        e.preventDefault();
        const persTopic = document.getElementById('admin-pers-topic').value.trim();
        const baseTopic = persTopic || adminSelectedCourseData?.topic_title;
        const title = baseTopic ? `ДЗ: ${baseTopic}` : 'Домашнее задание';
        const urls = [];
        if (adminSelectedCourseData?.hw_links) {
            urls.push(...adminSelectedCourseData.hw_links.map(l => typeof l === 'string' ? l : l.url));
        }
        document.getElementById('arch-h-title-input').value = title;
        document.getElementById('arch-h-hwurl-input').value = urls.filter(Boolean).join(' ');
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

        const cpUpdates = {};
        const nextCheckpoints = { ...(adminArchiveState.checkpoints_results || {}) };
        document.querySelectorAll('.cp-result-row').forEach(row => {
            const id = row.querySelector('.cp-id').value;
            const url = row.querySelector('.cp-solurl').value.trim();
            const feedback = row.querySelector('.cp-feedback').value.trim();
            if (url || feedback) {
                const entry = { student_hw_url: url, feedback: feedback };
                cpUpdates[id] = entry;
                nextCheckpoints[id] = entry;
            } else if (nextCheckpoints[id]) {
                cpUpdates[id] = deleteField();
                delete nextCheckpoints[id];
            }
        });

        const subjectPayload = {
            personal_topic_title: document.getElementById('admin-pers-topic').value.trim(),
            personal_hw_deadline: document.getElementById('admin-pers-deadline').value.trim(),
            personal_lesson_link: document.getElementById('admin-pers-link').value.trim(),
            personal_skill_tree_url: document.getElementById('admin-pers-skilltree').value.trim(),
            personal_theory_links: getPersonalLinks(persTheoryContainer, 'pers-theory-title', 'pers-theory-url'),
            personal_hw_links: getPersonalLinks(persHwContainer, 'pers-hw-title', 'pers-hw-url'),
            personal_reference_links: getPersonalLinks(persRefContainer, 'pers-ref-title', 'pers-ref-url'),
            archive_topics: adminArchiveState.topics,
            archive_hw: adminArchiveState.hw
        };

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
            adminArchiveState.isLegacyPhysics = false;
            status.textContent = "Успешно сохранено!";
            state.hasUnsavedAdminChanges = false;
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
