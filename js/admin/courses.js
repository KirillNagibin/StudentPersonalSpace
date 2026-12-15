import { db, doc, getDoc, setDoc, collection, getDocs } from '../firebase-config.js';
import { state } from '../state.js';
import { escapeHtml, inferCourseSubject, applySubjectTheme } from '../ui.js';
import { renderCourseFcCheckboxes, isAdminFlashcardsLoaded } from './flashcards.js';

function createTheoryLinkRow(title = '', url = '') {
    const row = document.createElement('div');
    row.className = 'form-row theory-link-row';
    row.innerHTML = `<div class="form-group" style="margin-bottom: 0;"><input type="text" class="form-input theory-link-title" placeholder="Название материала"></div>
                     <div class="form-group" style="margin-bottom: 0;"><input type="text" class="form-input theory-link-url" placeholder="Ссылка на PDF теории"></div>
                     <button class="btn-secondary remove-link-btn" style="padding: 12px; color: var(--error); border-color: #333;" title="удалить">✕</button>`;
    row.querySelector('.theory-link-title').value = title || '';
    row.querySelector('.theory-link-url').value = url || '';
    row.querySelector('.remove-link-btn').onclick = (e) => { e.preventDefault(); row.remove(); state.hasUnsavedAdminChanges = true; };
    document.getElementById('admin-theory-links-container').appendChild(row);
}

function createHwLinkRow(title = '', url = '') {
    const row = document.createElement('div');
    row.className = 'form-row hw-link-row';
    row.innerHTML = `<div class="form-group" style="margin-bottom: 0;"><input type="text" class="form-input hw-link-title" placeholder="Название (напр. Часть 1)"></div>
                     <div class="form-group" style="margin-bottom: 0;"><input type="text" class="form-input hw-link-url" placeholder="Ссылка на PDF"></div>
                     <button class="btn-secondary remove-link-btn" style="padding: 12px; color: var(--error); border-color: #333;" title="удалить">✕</button>`;
    row.querySelector('.hw-link-title').value = title || '';
    row.querySelector('.hw-link-url').value = url || '';
    row.querySelector('.remove-link-btn').onclick = (e) => { e.preventDefault(); row.remove(); state.hasUnsavedAdminChanges = true; };
    document.getElementById('admin-hw-links-container').appendChild(row);
}

function createRefLinkRow(title = '', url = '') {
    const row = document.createElement('div');
    row.className = 'form-row ref-link-row';
    row.innerHTML = `<div class="form-group" style="margin-bottom: 0;"><input type="text" class="form-input ref-link-title" placeholder="Название справочника"></div>
                     <div class="form-group" style="margin-bottom: 0;"><input type="text" class="form-input ref-link-url" placeholder="Ссылка на PDF"></div>
                     <button class="btn-secondary remove-link-btn" style="padding: 12px; color: var(--error); border-color: #333;" title="удалить">✕</button>`;
    row.querySelector('.ref-link-title').value = title || '';
    row.querySelector('.ref-link-url').value = url || '';
    row.querySelector('.remove-link-btn').onclick = (e) => { e.preventDefault(); row.remove(); state.hasUnsavedAdminChanges = true; };
    document.getElementById('admin-ref-links-container').appendChild(row);
}

function createTestLinkRow(id = '', title = '', url = '', limit = '', questions = '', status = 'active') {
    const testId = id || 'test_' + Date.now().toString(36) + Math.random().toString(36).substr(2, 5);
    const row = document.createElement('div');
    row.className = 'test-link-row card';
    row.style.marginBottom = '0';
    row.style.padding = '16px';
    row.innerHTML = `
        <input type="hidden" class="test-id">
        <div class="form-row" style="margin-bottom: 12px;">
            <div class="form-group" style="margin-bottom: 0; flex: 2;"><input type="text" class="form-input test-title" placeholder="Название теста"></div>
            <div class="form-group" style="margin-bottom: 0; flex: 1;"><input type="text" class="form-input test-limit" placeholder="Лимит (напр. 40 мин)"></div>
            <div class="form-group" style="margin-bottom: 0; flex: 1;"><input type="text" class="form-input test-questions" placeholder="Вопросы (напр. 10 шт)"></div>
        </div>
        <div class="form-row">
            <div class="form-group" style="margin-bottom: 0; flex: 2;"><input type="text" class="form-input test-url" placeholder="URL Google Form / Внешний тест"></div>
            <div class="form-group" style="margin-bottom: 0; flex: 1;">
                <select class="form-select test-status">
                    <option value="future">В перспективе</option>
                    <option value="active">Активно</option>
                    <option value="past">Завершено</option>
                </select>
            </div>
            <button class="btn-secondary remove-link-btn" style="padding: 12px; color: var(--error); border-color: #333;" title="удалить">✕</button>
        </div>
    `;
    row.querySelector('.test-id').value = testId;
    row.querySelector('.test-title').value = title || '';
    row.querySelector('.test-limit').value = limit || '';
    row.querySelector('.test-questions').value = questions || '';
    row.querySelector('.test-url').value = url || '';
    row.querySelector('.test-status').value = status || 'active';
    row.querySelector('.remove-link-btn').onclick = (e) => { e.preventDefault(); row.remove(); state.hasUnsavedAdminChanges = true; };
    document.getElementById('admin-tests-links-container').appendChild(row);
}

function createCourseCheckpointRow(id = '', title = '', url = '', status = 'gray') {
    const cpId = id || 'cp_' + Date.now().toString(36) + Math.random().toString(36).substr(2, 5);
    const row = document.createElement('div');
    row.className = 'course-cp-row card';
    row.style.marginBottom = '0';
    row.style.padding = '16px';
    row.innerHTML = `
        <input type="hidden" class="cp-id">
        <div class="form-row" style="margin-bottom: 12px;">
            <div class="form-group" style="margin-bottom: 0; flex: 2;"><input type="text" class="form-input cp-title" placeholder="Название среза"></div>
            <div class="form-group" style="margin-bottom: 0; flex: 2;"><input type="text" class="form-input cp-url" placeholder="URL задания (опц.)"></div>
        </div>
        <div class="form-row">
            <div class="form-group" style="margin-bottom: 0; flex: 1;">
                <select class="form-select cp-status">
                    <option value="gray">В перспективе</option>
                    <option value="yellow">Активно</option>
                    <option value="green">Завершено</option>
                </select>
            </div>
            <button class="btn-secondary remove-link-btn" style="padding: 12px; color: var(--error); border-color: #333;" title="удалить">✕</button>
        </div>
    `;
    row.querySelector('.cp-id').value = cpId;
    row.querySelector('.cp-title').value = title || '';
    row.querySelector('.cp-url').value = url || '';
    row.querySelector('.cp-status').value = status || 'gray';
    row.querySelector('.remove-link-btn').onclick = (e) => { e.preventDefault(); row.remove(); state.hasUnsavedAdminChanges = true; };
    document.getElementById('admin-course-checkpoints-container').appendChild(row);
}

export function renderCourseSelectOptions(selectEl, preferredSubject = null, prevVal = '', preserveUnsavedOption = false, placeholder = '-- Выберите курс --') {
    if (!selectEl) return;

    const physIds = [];
    const mathIds = [];
    Object.keys(state.coursesMeta).sort().forEach(id => {
        if (state.coursesMeta[id]?.subject === 'math') mathIds.push(id);
        else physIds.push(id);
    });

    const buildGroup = (label, ids) => {
        if (ids.length === 0) return '';
        const opts = ids.map(id => `<option value="${escapeHtml(id)}">${escapeHtml(id)}</option>`).join('');
        return `<optgroup label="${escapeHtml(label)}">${opts}</optgroup>`;
    };

    let html = `<option value="">${escapeHtml(placeholder)}</option>`;
    if (preferredSubject === 'math') {
        html += buildGroup('Математика', mathIds);
        html += buildGroup('Физика (другие курсы)', physIds);
    } else if (preferredSubject === 'physics') {
        html += buildGroup('Физика', physIds);
        html += buildGroup('Математика (другие курсы)', mathIds);
    } else {
        html += buildGroup('Физика', physIds);
        html += buildGroup('Математика', mathIds);
    }

    selectEl.innerHTML = html;

    if (prevVal) {
        if (state.coursesMeta[prevVal]) {
            selectEl.value = prevVal;
        } else if (preserveUnsavedOption) {
            const tempOpt = document.createElement('option');
            tempOpt.value = prevVal;
            tempOpt.textContent = prevVal;
            selectEl.appendChild(tempOpt);
            selectEl.value = prevVal;
        }
    }
}

export async function fetchCoursesForSelects() {
    try {
        const coursesSnap = await getDocs(collection(db, 'courses'));
        const physSelect = document.getElementById('admin-new-student-physics');
        const mathSelect = document.getElementById('admin-new-student-math');
        const changeCourseSelect = document.getElementById('admin-change-student-course');
        const courseIdSelect = document.getElementById('admin-course-id');

        const prevPhys = physSelect ? physSelect.value : '';
        const prevMath = mathSelect ? mathSelect.value : '';
        const prevChange = changeCourseSelect ? changeCourseSelect.value : '';
        const prevCourseId = courseIdSelect ? courseIdSelect.value : '';

        const nextMeta = {};
        coursesSnap.forEach(c => {
            if (c.id !== '_global_flashcards_') {
                const data = c.data();
                nextMeta[c.id] = { subject: inferCourseSubject(c.id, data.subject) };
            }
        });
        state.coursesMeta = nextMeta;

        renderCourseSelectOptions(physSelect, 'physics', prevPhys, false, '-- Выберите курс Физики --');
        renderCourseSelectOptions(mathSelect, 'math', prevMath, false, '-- Выберите курс Математики --');
        renderCourseSelectOptions(changeCourseSelect, state.adminCurrentSubject, prevChange, false, '-- Выберите новый курс --');
        renderCourseSelectOptions(courseIdSelect, null, prevCourseId, true, '-- Выберите курс --');
    } catch (e) {
        console.error(e);
    }
}

export async function loadCourseData(targetCourseId) {
    const adminCourseSelect = document.getElementById('admin-course-id');
    const courseForm = document.getElementById('admin-course-form');
    const courseId = (targetCourseId !== undefined ? targetCourseId : adminCourseSelect.value).trim();
    if (!courseId) {
        state.activeAdminCourseId = '';
        state.hasUnsavedAdminChanges = false;
        courseForm.style.opacity = '0.5';
        courseForm.style.pointerEvents = 'none';
        return;
    }

    try {
        const docSnap = await getDoc(doc(db, 'courses', courseId));
        document.getElementById('admin-theory-links-container').innerHTML = '';
        document.getElementById('admin-hw-links-container').innerHTML = '';
        document.getElementById('admin-ref-links-container').innerHTML = '';
        document.getElementById('admin-tests-links-container').innerHTML = '';
        document.getElementById('admin-course-checkpoints-container').innerHTML = '';

        if (docSnap.exists()) {
            const data = docSnap.data();
            const courseSubject = inferCourseSubject(courseId, data.subject);
            document.getElementById('admin-course-subject').value = courseSubject;
            state.adminCourseSubject = courseSubject;
            applySubjectTheme(courseSubject);

            document.getElementById('admin-course-start').value = data.start_date || '';
            document.getElementById('admin-course-end').value = data.end_date || '';
            document.getElementById('admin-topic-title').value = data.topic_title || '';
            document.getElementById('admin-hw-deadline').value = data.hw_deadline || '';
            document.getElementById('admin-skill-tree-url').value = data.skill_tree_url || '';
            document.getElementById('admin-lesson-link').value = data.lesson_link || '';

            renderCourseFcCheckboxes(data.allowed_flashcards ?? '*');

            if (data.theory_links && Array.isArray(data.theory_links) && data.theory_links.length > 0) {
                data.theory_links.forEach(link => {
                    typeof link === 'string' ? createTheoryLinkRow('', link) : createTheoryLinkRow(link.title, link.url);
                });
            } else {
                createTheoryLinkRow();
            }
            if (data.hw_links && Array.isArray(data.hw_links) && data.hw_links.length > 0) {
                data.hw_links.forEach(link => createHwLinkRow(link.title, link.url));
            } else {
                createHwLinkRow();
            }
            if (data.reference_links && Array.isArray(data.reference_links) && data.reference_links.length > 0) {
                data.reference_links.forEach(link => createRefLinkRow(link.title, link.url));
            } else {
                createRefLinkRow();
            }
            if (data.tests_list && Array.isArray(data.tests_list)) {
                data.tests_list.forEach(t => {
                    const limitVal = t.limit || t.details || '';
                    const questionsVal = t.questions || '';
                    createTestLinkRow(t.id, t.title, t.url, limitVal, questionsVal, t.status);
                });
            }
            if (data.checkpoints_list && Array.isArray(data.checkpoints_list)) {
                data.checkpoints_list.forEach(cp => createCourseCheckpointRow(cp.id, cp.title, cp.hw_url, cp.status));
            }
        } else {
            const presetSubject = state.coursesMeta[courseId]?.subject || inferCourseSubject(courseId);
            document.getElementById('admin-course-subject').value = presetSubject;
            state.adminCourseSubject = presetSubject;
            applySubjectTheme(presetSubject);

            courseForm.querySelectorAll('input:not(.theory-link-url, .hw-link-title, .hw-link-url, .ref-link-title, .ref-link-url, .test-title, .test-url, .test-limit, .test-questions, .cp-title, .cp-url)').forEach(input => { input.value = ''; });
            createTheoryLinkRow();
            createHwLinkRow();
            createRefLinkRow();
            renderCourseFcCheckboxes('*');
        }

        state.activeAdminCourseId = courseId;
        state.hasUnsavedAdminChanges = false;
        courseForm.style.opacity = '1';
        courseForm.style.pointerEvents = 'auto';
    } catch (error) {
        console.error("Ошибка чтения курса:", error);
    }
}

export async function saveCurrentAdminCourse(explicitCourseId) {
    const saveBtn = document.getElementById('admin-save-course');
    const statusMsg = document.getElementById('admin-save-status');
    const courseId = (explicitCourseId || state.activeAdminCourseId || document.getElementById('admin-course-id').value).trim();
    if (!courseId) return;

    saveBtn.disabled = true;
    saveBtn.innerHTML = "Сохранение...";
    statusMsg.textContent = "";

    const getLinks = (selector, titleCls, urlCls) => {
        const arr = [];
        document.querySelectorAll(selector).forEach(row => {
            const title = row.querySelector(titleCls).value.trim();
            const url = row.querySelector(urlCls).value.trim();
            if (title || url) arr.push({ title, url });
        });
        return arr;
    };

    const testsList = [];
    document.querySelectorAll('.test-link-row').forEach(row => {
        const id = row.querySelector('.test-id').value;
        const title = row.querySelector('.test-title').value.trim();
        const limit = row.querySelector('.test-limit').value.trim();
        const questions = row.querySelector('.test-questions').value.trim();
        const url = row.querySelector('.test-url').value.trim();
        const status = row.querySelector('.test-status').value;
        if (title) testsList.push({ id, title, limit, questions, url, status });
    });

    const checkpointsList = [];
    document.querySelectorAll('.course-cp-row').forEach(row => {
        const id = row.querySelector('.cp-id').value;
        const title = row.querySelector('.cp-title').value.trim();
        const url = row.querySelector('.cp-url').value.trim();
        const status = row.querySelector('.cp-status').value;
        if (title) checkpointsList.push({ id, title, hw_url: url, status });
    });

    const courseSubject = document.getElementById('admin-course-subject').value === 'math' ? 'math' : 'physics';
    const courseData = {
        subject: courseSubject,
        start_date: document.getElementById('admin-course-start').value,
        end_date: document.getElementById('admin-course-end').value,
        topic_title: document.getElementById('admin-topic-title').value,
        hw_deadline: document.getElementById('admin-hw-deadline').value,
        skill_tree_url: document.getElementById('admin-skill-tree-url').value.trim(),
        lesson_link: document.getElementById('admin-lesson-link').value.trim(),
        theory_links: getLinks('.theory-link-row', '.theory-link-title', '.theory-link-url'),
        hw_links: getLinks('.hw-link-row', '.hw-link-title', '.hw-link-url'),
        reference_links: getLinks('.ref-link-row', '.ref-link-title', '.ref-link-url'),
        tests_list: testsList,
        checkpoints_list: checkpointsList
    };

    // Сохраняем allowed_flashcards только если глобальная база карточек уже загрузилась
    if (isAdminFlashcardsLoaded()) {
        const checkAll = document.getElementById('fc-check-all');
        if (checkAll) {
            if (checkAll.checked) {
                courseData.allowed_flashcards = '*';
            } else {
                const checkedBoxes = document.querySelectorAll('.fc-topic-checkbox:checked');
                const vals = Array.from(checkedBoxes).map(cb => cb.value);
                courseData.allowed_flashcards = vals.join(', ');
            }
        }
    }

    try {
        await setDoc(doc(db, 'courses', courseId), courseData, { merge: true });
        statusMsg.textContent = "Успешно сохранено!";
        await fetchCoursesForSelects();
        setTimeout(() => { statusMsg.textContent = ""; }, 3000);
        state.hasUnsavedAdminChanges = false;
    } catch (error) {
        console.error("Ошибка сохранения курса:", error);
        statusMsg.textContent = "Ошибка при сохранении.";
    } finally {
        saveBtn.disabled = false;
        saveBtn.innerHTML = "Сохранить изменения курса";
    }
}

export function setupAdminCourses() {
    document.getElementById('admin-add-theory-link').onclick = (e) => { e.preventDefault(); createTheoryLinkRow(); state.hasUnsavedAdminChanges = true; };
    document.getElementById('admin-add-hw-link').onclick = (e) => { e.preventDefault(); createHwLinkRow(); state.hasUnsavedAdminChanges = true; };
    document.getElementById('admin-add-ref-link').onclick = (e) => { e.preventDefault(); createRefLinkRow(); state.hasUnsavedAdminChanges = true; };
    document.getElementById('admin-add-test-link').onclick = (e) => { e.preventDefault(); createTestLinkRow(); state.hasUnsavedAdminChanges = true; };
    document.getElementById('admin-add-course-checkpoint').onclick = (e) => { e.preventDefault(); createCourseCheckpointRow(); state.hasUnsavedAdminChanges = true; };

    document.getElementById('admin-course-subject').addEventListener('change', (e) => {
        const subject = e.target.value === 'math' ? 'math' : 'physics';
        state.adminCourseSubject = subject;
        applySubjectTheme(subject);
        state.hasUnsavedAdminChanges = true;
    });

    document.getElementById('admin-create-course-ui').onclick = () => {
        document.getElementById('new-course-id-input').value = '';
        document.getElementById('new-course-subject-input').value = state.adminCourseSubject || 'physics';
        document.getElementById('course-create-error').textContent = '';
        document.getElementById('course-create-modal').classList.add('active');
        document.getElementById('new-course-id-input').focus();
    };

    document.getElementById('confirm-create-course').onclick = async () => {
        const newId = document.getElementById('new-course-id-input').value.trim();
        const newSubject = document.getElementById('new-course-subject-input').value === 'math' ? 'math' : 'physics';
        const errEl = document.getElementById('course-create-error');
        const adminCourseSelect = document.getElementById('admin-course-id');
        const statusMsg = document.getElementById('admin-save-status');

        errEl.textContent = '';
        if (!newId) {
            errEl.textContent = 'Введите название или ID курса.';
            return;
        }
        if (newId.includes('/')) {
            errEl.textContent = 'Название курса не может содержать символ "/".';
            return;
        }
        if (newId === '_global_flashcards_' || newId === '.' || newId === '..') {
            errEl.textContent = 'Это системное имя, выберите другое название.';
            return;
        }
        if (newId.length > 100) {
            errEl.textContent = 'Название курса слишком длинное (максимум 100 символов).';
            return;
        }

        document.getElementById('course-create-modal').classList.remove('active');

        if (state.hasUnsavedAdminChanges && state.activeAdminCourseId && state.activeAdminCourseId !== newId) {
            await saveCurrentAdminCourse(state.activeAdminCourseId);
        }

        state.coursesMeta[newId] = { subject: newSubject };
        const optionExists = Array.from(adminCourseSelect.options).some(opt => opt.value === newId);
        if (!optionExists) {
            const newOpt = document.createElement('option');
            newOpt.value = newId;
            newOpt.textContent = newId;
            adminCourseSelect.appendChild(newOpt);
        }
        adminCourseSelect.value = newId;

        await loadCourseData(newId);

        statusMsg.textContent = "Курс готов к заполнению. Нажмите 'Сохранить изменения' для сохранения.";
    };

    document.getElementById('admin-course-id').addEventListener('change', async () => {
        const nextCourseId = document.getElementById('admin-course-id').value.trim();
        if (state.hasUnsavedAdminChanges && state.activeAdminCourseId && state.activeAdminCourseId !== nextCourseId) {
            await saveCurrentAdminCourse(state.activeAdminCourseId);
        }
        await loadCourseData(nextCourseId);
    });

    document.getElementById('admin-save-course').onclick = async () => {
        await saveCurrentAdminCourse();
    };

    fetchCoursesForSelects();
}
