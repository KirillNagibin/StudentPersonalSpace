import {
    db,
    secondaryAuth,
    createUserWithEmailAndPassword,
    signOut,
    doc,
    getDoc,
    setDoc,
    collection,
    getDocs,
    query
} from '../../firebase-config.js?v=20261216a';
import { state } from '../../state.js?v=20261216a';
import { escapeHtml, setAdminSubjectUI } from '../../ui.js?v=20261216a';
import { getInitials } from '../../utils.js?v=20261216a';
import { studentAdmin, getStudentSubjectMeta } from './store.js?v=20261216a';

export function updateEditorStudentHeader() {
    const data = state.adminRawUserData || {};
    const nameEl = document.getElementById('editor-student-name');
    const avatarEl = document.getElementById('editor-student-avatar');
    const { subjClass } = getStudentSubjectMeta(data);
    if (nameEl) nameEl.textContent = data.name || 'Без имени';
    if (avatarEl) {
        avatarEl.textContent = getInitials(data.name);
        if (subjClass === 'subj-physics') avatarEl.style.background = '#2196F3';
        else if (subjClass === 'subj-math') avatarEl.style.background = '#4CAF50';
        else if (subjClass === 'subj-both') avatarEl.style.background = 'linear-gradient(135deg, #2196F3 0%, #4CAF50 100%)';
        else avatarEl.style.background = '#555';
    }
}

export function renderStudentsRoster() {
    const grid = document.getElementById('admin-students-grid');
    const countEl = document.getElementById('admin-roster-count');
    if (!grid) return;

    const q = studentAdmin.rosterSearch.trim().toLowerCase();
    const filtered = studentAdmin.roster.filter(({ data, pendingCount }) => {
        const { physCourse, mathCourse, hasPhys, hasMath } = getStudentSubjectMeta(data);
        if (studentAdmin.rosterFilter === 'pending' && pendingCount <= 0) return false;
        if (studentAdmin.rosterFilter === 'physics' && !hasPhys) return false;
        if (studentAdmin.rosterFilter === 'math' && !hasMath) return false;
        if (q) {
            const hay = `${data.name || ''} ${physCourse} ${mathCourse}`.toLowerCase();
            if (!hay.includes(q)) return false;
        }
        return true;
    });

    if (countEl) {
        countEl.textContent = filtered.length === studentAdmin.roster.length
            ? `Всего: ${studentAdmin.roster.length}`
            : `Показано: ${filtered.length} из ${studentAdmin.roster.length}`;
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
                <div class="roster-avatar">${escapeHtml(getInitials(data.name))}</div>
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

export async function selectStudentByUid(uid) {
    if (state.hasUnsavedAdminChanges && state.triggerAdminAutoSave) {
        await state.triggerAdminAutoSave();
    }
    studentAdmin.hooks.closeStudentPanel();

    const studentSelector = document.getElementById('admin-student-selector');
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

    const { hasPhys, hasMath } = getStudentSubjectMeta(state.adminRawUserData);
    const smartSubject = (!hasPhys && hasMath) ? 'math' : 'physics';
    setAdminSubjectUI(smartSubject);

    await studentAdmin.hooks.renderAdminStudentEditor();
}

export async function fetchStudentsForAdmin() {
    const studentSelector = document.getElementById('admin-student-selector');
    try {
        const [usersSnap, progressSnap] = await Promise.all([
            getDocs(query(collection(db, 'users'))),
            getDocs(collection(db, 'students_progress'))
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

        const currentSelection = state.selectedStudentUid || (studentSelector ? studentSelector.value : '');
        if (studentSelector) studentSelector.innerHTML = '<option value="">-- Быстро переключить --</option>';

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

        students.sort((a, b) => {
            if (b.pendingCount !== a.pendingCount) return b.pendingCount - a.pendingCount;
            return (a.data.name || '').localeCompare(b.data.name || '', 'ru');
        });

        studentAdmin.roster = students;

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

        if (studentSelector) {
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
        }
        renderStudentsRoster();
    } catch (error) {
        console.error('Ошибка загрузки учеников:', error);
        const grid = document.getElementById('admin-students-grid');
        if (grid) {
            grid.innerHTML = `<div class="placeholder-text" style="grid-column: 1 / -1; color: var(--error);">Не удалось загрузить учеников: ${escapeHtml(error.message || 'ошибка сети')}<br><button type="button" class="btn-secondary retry-students-btn" style="margin-top: 12px;">Повторить</button></div>`;
            const retryBtn = grid.querySelector('.retry-students-btn');
            if (retryBtn) retryBtn.onclick = () => fetchStudentsForAdmin();
        }
    }
}

export function setupRosterEvents() {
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
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && createStudentModal && createStudentModal.classList.contains('active')) {
            closeCreateStudentModal();
        }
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
            status.textContent = 'Заполните все текстовые поля.';
            status.style.color = 'var(--error)';
            return;
        }

        const email = loginRaw.includes('@') ? loginRaw : `${loginRaw.toLowerCase().replace(/\s+/g, '')}@platform.local`;
        btn.disabled = true;
        btn.textContent = 'Создание...';
        status.textContent = '';

        try {
            const userCredential = await createUserWithEmailAndPassword(secondaryAuth, email, pwd);
            const newUid = userCredential.user.uid;
            await setDoc(doc(db, 'users', newUid), {
                name,
                role: 'student',
                course_id: physCourseId,
                physics_course_id: physCourseId,
                math_course_id: mathCourseId,
                is_individual: isInd
            });
            await signOut(secondaryAuth);

            status.textContent = 'Ученик создан!';
            status.style.color = 'var(--accent)';
            document.getElementById('admin-new-student-login').value = '';
            document.getElementById('admin-new-student-pwd').value = '';
            document.getElementById('admin-new-student-name').value = '';
            fetchStudentsForAdmin();
            setTimeout(() => {
                status.textContent = '';
                closeCreateStudentModal();
            }, 1000);
        } catch (err) {
            status.textContent = 'Ошибка: ' + err.message;
            status.style.color = 'var(--error)';
        } finally {
            btn.disabled = false;
            btn.textContent = 'Создать ученика';
        }
    };

    document.getElementById('btn-back-to-roster').onclick = (e) => {
        e.preventDefault();
        selectStudentByUid('');
    };

    const rosterSearchEl = document.getElementById('admin-roster-search');
    if (rosterSearchEl) {
        rosterSearchEl.addEventListener('input', (e) => {
            studentAdmin.rosterSearch = e.target.value || '';
            renderStudentsRoster();
        });
    }

    document.querySelectorAll('.roster-filter-btn').forEach(btn => {
        btn.onclick = (e) => {
            e.preventDefault();
            studentAdmin.rosterFilter = btn.dataset.filter || 'all';
            document.querySelectorAll('.roster-filter-btn').forEach(b => b.classList.toggle('active', b === btn));
            renderStudentsRoster();
        };
    });

    const studentSelector = document.getElementById('admin-student-selector');
    if (studentSelector) {
        studentSelector.onchange = async (e) => {
            await selectStudentByUid(e.target.value);
        };
    }
}
