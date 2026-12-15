export const state = {
    unsubCourse: null,
    unsubProgress: null,

    currentCourseData: null,
    currentProgressData: null,
    currentUserUid: null,
    currentUserName: null,

    // Состояние ученика
    studentCurrentSubject: 'physics',
    studentRawDbData: {},
    studentFilesQueue: [],
    isUploadingHw: false,

    // Состояние админки
    adminCurrentSubject: 'physics',
    adminCourseSubject: 'physics',
    adminFcFilter: 'all',
    coursesMeta: {},
    adminRawUserData: {},
    selectedStudentUid: null,
    activeAdminCourseId: '',
    _hasUnsavedAdminChanges: false,
    onUnsavedAdminChange: null,
    get hasUnsavedAdminChanges() {
        return this._hasUnsavedAdminChanges;
    },
    set hasUnsavedAdminChanges(val) {
        const next = Boolean(val);
        this._hasUnsavedAdminChanges = next;
        if (typeof this.onUnsavedAdminChange === 'function') {
            this.onUnsavedAdminChange(next);
        }
    },
    adminLogicSetup: false,

    // Callback автосохранения (регистрируется при инициализации админки)
    triggerAdminAutoSave: null
};
