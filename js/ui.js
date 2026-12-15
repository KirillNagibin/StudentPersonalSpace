import { state } from './state.js';

export function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

export function hasTestScore(score) {
    return score !== undefined && score !== null && String(score).trim() !== '';
}

export function buildSkillTreeUrl(baseUrl, studentUid, isAdmin = false) {
    const cleanBase = baseUrl.trim();
    const separator = cleanBase.includes('?') ? '&' : '?';
    return isAdmin
        ? `${cleanBase}${separator}student=${studentUid}&admin=true`
        : `${cleanBase}${separator}student=${studentUid}`;
}

export function setStudentSubjectUI(subject) {
    state.studentCurrentSubject = subject;
    document.title = subject === 'math' ? 'Личный кабинет | Математика' : 'Личный кабинет | Физика';
    document.querySelectorAll('.student-subject-tab').forEach(b => {
        if (b.dataset.subject === subject) {
            b.classList.add('active');
            b.style.backgroundColor = 'var(--bg-hover)';
        } else {
            b.classList.remove('active');
            b.style.backgroundColor = 'transparent';
        }
    });
}

export function createSafeLinkElement(url, text, iconName, className = 'pdf-link') {
    const a = document.createElement('a');
    a.href = url;
    a.className = className;
    a.target = '_blank';
    if (iconName) {
        const icon = document.createElement('i');
        icon.setAttribute('data-lucide', iconName);
        icon.style.width = '18px';
        a.appendChild(icon);
        a.appendChild(document.createTextNode(' '));
    }
    a.appendChild(document.createTextNode(text));
    return a;
}

export function setupGlobalUI() {
    window.switchView = function (viewId, element) {
        document.querySelectorAll('#student-view .nav-item').forEach(el => el.classList.remove('active'));
        element.classList.add('active');

        document.querySelectorAll('#student-view .view').forEach(el => el.classList.remove('active'));
        const targetView = document.getElementById('view-' + viewId);
        targetView.classList.add('active');

        if (viewId === 'skilltree') {
            const iframe = document.getElementById('skilltree-frame');
            const src = iframe.getAttribute('src');
            const dataSrc = iframe.getAttribute('data-src');
            if ((!src || src === "") && dataSrc) iframe.setAttribute('src', dataSrc);
        }
        if (window.innerWidth <= 768) document.getElementById('sidebar').classList.remove('open');
    };

    window.toggleSidebar = function (sidebarId) {
        document.getElementById(sidebarId).classList.toggle('open');
    };

    window.switchAdminView = async function (viewId, element) {
        if (state.triggerAdminAutoSave) {
            await state.triggerAdminAutoSave();
        }

        document.querySelectorAll('#admin-view .nav-item').forEach(el => el.classList.remove('active'));
        element.classList.add('active');
        document.querySelectorAll('.admin-section').forEach(el => el.classList.remove('active'));
        document.getElementById('admin-section-' + viewId).classList.add('active');
        if (window.innerWidth <= 768) document.getElementById('admin-sidebar').classList.remove('open');
    };

    window.toggleAccordion = function (element) {
        element.classList.toggle('open');
        const content = element.nextElementSibling;
        content.classList.toggle('active');
    };

    window.openTestOverlay = function (url) {
        document.getElementById('test-overlay-iframe').src = url;
        document.getElementById('test-overlay').classList.add('active');
    };

    window.closeTestOverlay = function () {
        document.getElementById('test-overlay-iframe').src = '';
        document.getElementById('test-overlay').classList.remove('active');
    };
}
