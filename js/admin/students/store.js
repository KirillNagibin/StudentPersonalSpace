export const studentAdmin = {
    roster: [],
    rosterFilter: 'all',
    rosterSearch: '',
    archive: {
        topics: [],
        hw: [],
        pending_hw: [],
        removed_pending_hw: [],
        checkpoints_results: {},
        dirtyCheckpoints: new Set(),
        isLegacyPhysics: false
    },
    archiveEdit: {
        topic: -1,
        hw: -1,
        pendingHw: null
    },
    selectedCourseData: null,
    latestTestsResults: {},
    overrides: {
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
    },
    pendingSkillTreeUrl: '',
    modal: null,
    hooks: {
        updateCockpitSummaries: () => {},
        openStudentPanel: () => {},
        closeStudentPanel: () => {},
        fetchStudentsForAdmin: async () => {},
        renderAdminStudentEditor: async () => {},
        openPreview: () => {},
        closePreview: () => {},
        refreshArchiveLinkChips: () => {}
    }
};

export function getEffectiveTestsList() {
    return studentAdmin.overrides.usePersonalTests
        ? studentAdmin.overrides.tests
        : (studentAdmin.selectedCourseData?.tests_list || []);
}

export function getEffectiveCheckpointsList() {
    return studentAdmin.overrides.usePersonalCheckpoints
        ? studentAdmin.overrides.checkpoints
        : (studentAdmin.selectedCourseData?.checkpoints_list || []);
}

export function getEffectiveAllowedFc() {
    if (studentAdmin.overrides.usePersonalFc) {
        return studentAdmin.overrides.allowedFc;
    }
    return studentAdmin.selectedCourseData ? (studentAdmin.selectedCourseData.allowed_flashcards ?? '*') : '';
}

export function getStudentSubjectMeta(data) {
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
