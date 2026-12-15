import {
    auth,
    db,
    signInWithEmailAndPassword,
    onAuthStateChanged,
    signOut,
    doc,
    getDoc
} from './firebase-config.js?v=20261215a';
import { state } from './state.js?v=20261215a';
import { setupGlobalUI, setStudentSubjectUI, applySubjectTheme } from './ui.js?v=20261215a';
import { setupHomeworkUpload } from './homework-upload.js?v=20261215a';
import { setupStudentLogic, loadStudentSubjectData } from './student.js?v=20261215a';
import { setupAdminFlashcards } from './admin/flashcards.js?v=20261215a';
import { setupAdminCourses } from './admin/courses.js?v=20261215a';
import { setupAdminStudents } from './admin/students.js?v=20261215a';

if (window.lucide) window.lucide.createIcons();

setupGlobalUI();
setupHomeworkUpload();
setupStudentLogic();

const loginScreen = document.getElementById('login-screen');
const appScreen = document.getElementById('app-screen');
const loginBtn = document.getElementById('login-btn');
const errorMsg = document.getElementById('login-error');
const togglePwdBtn = document.getElementById('toggle-password-btn');
const pwdInput = document.getElementById('password-input');

function setupAdminLogic() {
    const triggerAdminAutoSave = async () => {
        if (!state.hasUnsavedAdminChanges) return;

        const courseActive = document.getElementById('admin-section-courses').classList.contains('active');
        const studentsActive = document.getElementById('admin-section-students').classList.contains('active');
        const fcActive = document.getElementById('admin-section-flashcards').classList.contains('active');

        if (courseActive) {
            const btn = document.getElementById('admin-save-course');
            if (btn && !btn.disabled) await btn.onclick();
        } else if (studentsActive) {
            const btn = document.getElementById('admin-save-progress');
            if (btn && !btn.disabled) await btn.onclick();
        } else if (fcActive) {
            const btn = document.getElementById('admin-fc-save-db');
            if (btn && !btn.disabled) await btn.onclick();
        }
    };

    state.triggerAdminAutoSave = triggerAdminAutoSave;
    window.triggerAdminAutoSave = triggerAdminAutoSave;

    const stickyBar = document.getElementById('admin-sticky-save-bar');
    const stickyBtn = document.getElementById('admin-sticky-save-btn');
    const modalSaveBtn = document.getElementById('student-modal-save-btn');
    const courseModalSaveBtn = document.getElementById('course-modal-save-btn');
    state.onUnsavedAdminChange = (hasUnsaved) => {
        if (stickyBar) stickyBar.classList.toggle('visible', hasUnsaved);
        if (modalSaveBtn) modalSaveBtn.classList.toggle('has-unsaved', hasUnsaved);
        if (courseModalSaveBtn) courseModalSaveBtn.classList.toggle('has-unsaved', hasUnsaved);
    };
    if (stickyBtn) {
        stickyBtn.onclick = async () => {
            stickyBtn.disabled = true;
            stickyBtn.textContent = 'Сохранение...';
            try {
                await triggerAdminAutoSave();
            } finally {
                stickyBtn.disabled = false;
                stickyBtn.textContent = 'Сохранить';
            }
        };
    }

    document.getElementById('admin-student-editor').addEventListener('input', (e) => {
        if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT') {
            state.hasUnsavedAdminChanges = true;
        }
    });

    document.getElementById('admin-course-form').addEventListener('input', (e) => {
        if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT') {
            state.hasUnsavedAdminChanges = true;
        }
    });

    setupAdminFlashcards();
    setupAdminCourses();
    setupAdminStudents();
}

window.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && state.hasUnsavedAdminChanges && state.triggerAdminAutoSave) {
        state.triggerAdminAutoSave();
    }
});

window.addEventListener('beforeunload', (e) => {
    if (state.isUploadingHw || state.studentFilesQueue.length > 0 || state.hasUnsavedAdminChanges) {
        if (state.hasUnsavedAdminChanges && state.triggerAdminAutoSave) {
            state.triggerAdminAutoSave();
        }
        e.preventDefault();
        e.returnValue = '';
    }
});

togglePwdBtn.addEventListener('click', () => {
    const type = pwdInput.getAttribute('type') === 'password' ? 'text' : 'password';
    pwdInput.setAttribute('type', type);
    togglePwdBtn.innerHTML = type === 'password'
        ? '<i data-lucide="eye" style="width: 20px; height: 20px;"></i>'
        : '<i data-lucide="eye-off" style="width: 20px; height: 20px;"></i>';
    if (window.lucide) window.lucide.createIcons({ root: togglePwdBtn });
});

document.querySelectorAll('.logout-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
        try {
            await signOut(auth);
        } catch (error) {
            console.error("Ошибка при выходе:", error);
        }
    });
});

loginBtn.addEventListener('click', async () => {
    const rawLogin = document.getElementById('login-input').value.trim();
    const pwd = document.getElementById('password-input').value;
    if (!rawLogin || !pwd) { errorMsg.textContent = "Введите логин и пароль"; return; }

    const email = rawLogin.includes('@') ? rawLogin : `${rawLogin.toLowerCase().replace(/\s+/g, '')}@platform.local`;

    loginBtn.disabled = true;
    loginBtn.textContent = "Загрузка...";
    errorMsg.textContent = "";

    try {
        await signInWithEmailAndPassword(auth, email, pwd);
    } catch (error) {
        console.error(error);
        errorMsg.textContent = "Неверный логин или пароль";
        loginBtn.disabled = false;
        loginBtn.textContent = "Войти";
    }
});

pwdInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') loginBtn.click();
});
document.getElementById('login-input').addEventListener('keypress', (e) => {
    if (e.key === 'Enter') pwdInput.focus();
});

onAuthStateChanged(auth, async (user) => {
    if (user) {
        state.currentUserUid = user.uid;
        loginScreen.style.display = 'none';
        appScreen.style.display = 'flex';
        loginBtn.disabled = false;
        loginBtn.textContent = "Войти";

        try {
            const userRef = doc(db, 'users', user.uid);
            const userSnap = await getDoc(userRef);

            if (userSnap.exists()) {
                const userData = userSnap.data();
                state.currentUserName = userData.name || user.email.split('@')[0];
                const role = userData.role || 'student';

                let initials = "УЧ";
                if (state.currentUserName) {
                    const nameParts = state.currentUserName.trim().split(/\s+/);
                    if (nameParts.length > 1) {
                        initials = (nameParts[0][0] + nameParts[1][0]).toUpperCase();
                    } else if (nameParts.length === 1 && nameParts[0].length > 0) {
                        initials = nameParts[0].substring(0, 2).toUpperCase();
                    }
                }

                if (role === 'admin') {
                    document.title = 'Управление | Кабинет';
                    applySubjectTheme(state.adminCurrentSubject || 'physics');
                    document.getElementById('student-view').classList.remove('active');
                    document.getElementById('admin-view').classList.add('active');
                    document.getElementById('admin-profile-name').textContent = state.currentUserName;
                    document.getElementById('admin-profile-avatar').textContent = initials;
                    if (!state.adminLogicSetup) {
                        setupAdminLogic();
                        state.adminLogicSetup = true;
                    }
                } else {
                    document.getElementById('admin-view').classList.remove('active');
                    document.getElementById('student-view').classList.add('active');

                    document.getElementById('profile-name').textContent = state.currentUserName;
                    document.getElementById('student-profile-avatar').textContent = initials;
                    document.getElementById('dash-greeting-name').textContent = state.currentUserName.split(' ')[0];

                    state.studentRawDbData = userData;

                    const hasPhysics = Boolean(userData.physics_course_id || userData.course_id);
                    const hasMath = Boolean(userData.math_course_id);
                    const switcher = document.getElementById('student-subject-switcher');
                    if (switcher) {
                        switcher.style.display = (hasPhysics && hasMath) ? 'flex' : 'none';
                    }

                    // Умный выбор предмета при загрузке: если физики нет, но есть матем, открываем матем
                    const defaultSubject = (!hasPhysics && hasMath) ? 'math' : 'physics';
                    setStudentSubjectUI(defaultSubject);

                    loadStudentSubjectData();
                }
            } else {
                document.getElementById('admin-view').classList.remove('active');
                document.getElementById('student-view').classList.add('active');
            }
        } catch (error) {
            console.error("Ошибка базы данных:", error);
        }
        if (window.lucide) window.lucide.createIcons();
    } else {
        state.currentUserUid = null;
        state.currentUserName = null;
        state.studentRawDbData = {};
        state.studentFilesQueue = [];
        state.hasUnsavedAdminChanges = false;
        const switcher = document.getElementById('student-subject-switcher');
        if (switcher) switcher.style.display = 'none';
        setStudentSubjectUI('physics');
        document.title = 'Личный кабинет | Вход';
        appScreen.style.display = 'none';
        document.getElementById('student-view').classList.remove('active');
        document.getElementById('admin-view').classList.remove('active');
        loginScreen.style.display = 'flex';
        document.getElementById('login-input').value = "";
        document.getElementById('password-input').value = "";
        if (state.unsubCourse) state.unsubCourse();
        if (state.unsubProgress) state.unsubProgress();
        state.unsubCourse = null;
        state.unsubProgress = null;
        state.currentCourseData = null;
        state.currentProgressData = null;
        const skillTree = document.getElementById('skilltree-frame');
        if (skillTree) { skillTree.src = ''; delete skillTree.dataset.loadedUrl; }
        const stOverlay = document.getElementById('student-view-overlay');
        if (stOverlay) stOverlay.classList.remove('open');
        const admOverlay = document.getElementById('student-panel-overlay');
        if (admOverlay) admOverlay.classList.remove('open');
        const courseOverlay = document.getElementById('course-panel-overlay');
        if (courseOverlay) courseOverlay.classList.remove('open');
        const createStudentModal = document.getElementById('create-student-modal');
        if (createStudentModal) createStudentModal.classList.remove('active');
        const createCourseModal = document.getElementById('course-create-modal');
        if (createCourseModal) createCourseModal.classList.remove('active');
    }
});
