var express = require('express');
var app = express();
var session = require('express-session');
var db = require('./dbconfig');
const bcrypt = require('bcrypt');

app.set('view engine', 'ejs');
app.use(session({
   secret: 'yoursecret',
   resave: true,
   saveUninitialized: true
}));
app.use('/public', express.static('public'));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Middleware para proteger rutas según rol
function isLoggedIn(req, res, next) {
    if (req.session.loggedin) next();
    else res.redirect('/login');
}

function isAdmin(req, res, next) {
    if (req.session.role === 'admin') next();
    else res.status(403).send("Access denied: Admin only");
}

function isInstructor(req, res, next) {
    if (req.session.role === 'instructor') next();
    else res.status(403).send("Access denied: Instructor only");
}

function isStudent(req, res, next) {
    if (req.session.role === 'student') next();
    else res.status(403).send("Access denied: Students only");
}

// Logger simple
app.use((req, res, next) => {
   console.log("Request received:", req.method, req.url);
   next();
});

// Routes generales
app.get('/', (req, res) => res.render('home'));
// app.get('/classes', (req, res) => res.render('classes'));
app.get('/contact', (req, res) => res.render('contact'));
app.get('/login', (req, res) => res.render('login'));
app.get('/register', (req, res) => res.render('register'));

app.get('/privacy-policy', (req, res) => {
    res.render('privacy-policy'); 
});

// Registro de usuarios
app.post('/register', async (req, res) => { 
    const { first_name, last_name, email, username, password } = req.body;

    if (!first_name || !last_name || !email || !username || !password) {
        return res.send("Please fill in all required fields.");
    }

    try {
        const hashedPassword = await bcrypt.hash(password, 10);
        const sql = `INSERT INTO users
                     (first_name, last_name, email, username, password, role)
                     VALUES (?, ?, ?, ?, ?, ?)`;
        db.query(sql, [first_name, last_name, email, username, hashedPassword, 'student'], (err, result) => {
            if (err) return res.send("Error registering user.");
            res.send("User registered successfully ✅ <a href='/login'>Go to login</a>");
        });
    } catch (error) {
        console.error(error);
        res.send("Internal server error.");
    }
});

// Login
app.post('/login', (req, res) => {
    const { username, password } = req.body;
    if (!username || !password) return res.send("Please enter username and password");

    db.query("SELECT * FROM users WHERE username = ?", [username], async (err, results) => {
        if (err) return res.send("Login error");
        if (results.length === 0) return res.send("User not found");

        const user = results[0];
        const match = await bcrypt.compare(password, user.password);

        if (match) {
            req.session.loggedin = true;
            req.session.userId = user.id;
            req.session.username = user.username;
            req.session.first_name = user.first_name;
            req.session.role = user.role;

            if (user.role === 'student') res.redirect('/students');
            else if (user.role === 'instructor') res.redirect('/instructor');
            else if (user.role === 'admin') res.redirect('/admin');
            else res.send("Role not recognized");
        } else {
            res.send("Invalid Password ❌");
        }
    });
});

// Página pública de clases
app.get('/classes', (req, res) => {
    const sql = `
        SELECT 
            c.id,
            c.class_name,
            c.description,
            s.day_of_week,
            TIME_FORMAT(s.start_time, '%H:%i') AS start_time,
            TIME_FORMAT(s.end_time, '%H:%i') AS end_time,
            s.status AS schedule_status
        FROM classes c
        LEFT JOIN class_schedules s ON c.id = s.class_id
        WHERE s.status = 'active' OR s.status IS NULL
        ORDER BY c.class_name ASC
    `;

    db.query(sql, (err, classes) => {
        if (err) {
            console.error("Error fetching classes7:", err);
            return res.status(500).send("❌ Error fetching classes8");
        }

        res.render('classes', { classes });
    });
});


//contacto
// GET - mostrar formulario de contacto
app.get('/contact', (req, res) => {
    const message = req.session.message || null; // Tomamos mensaje si existe
    delete req.session.message; // Limpiamos mensaje para que aparezca solo una vez
    res.render('contact', { message }); // PASAR message a la vista
});

app.post('/contact', (req, res) => {
    const { name, email, subject, message } = req.body;

    if (!name || !email || !subject || !message) {
        req.session.message = "❌ Please fill in all fields";
        return res.redirect('/contact');
    }

    // Guardar en DB
    const sql = `INSERT INTO contact_messages (name, email, subject, message) VALUES (?, ?, ?, ?)`;
    db.query(sql, [name, email, subject, message], (err) => {
        if (err) {
            console.error(err);
            req.session.message = "❌ Error sending message";
            return res.redirect('/contact');
        }

        req.session.message = "✅ Your message has been sent!";
        res.redirect('/contact');
    });
});


// Logout
app.get('/logout', (req, res) => {
   req.session.destroy();
   res.redirect('/login');
});

/* ==========================
   DASHBOARD STUDENT
========================== */
app.get('/students', isLoggedIn, isStudent, (req, res) => {
    const studentId = req.session.userId;

    const classesSql = `
        SELECT s.id AS schedule_id, c.id AS class_id, c.class_name, c.description,
               CONCAT(u.first_name, ' ', u.last_name) AS instructor_name,
               s.day_of_week, s.start_time, s.end_time, s.status AS schedule_status
        FROM class_schedules s
        JOIN classes c ON s.class_id = c.id
        JOIN users u ON s.instructor_id = u.id
        WHERE s.status = 'active'
        ORDER BY c.class_name, s.day_of_week, s.start_time
    `;

    db.query(classesSql, (err, classes) => {
        if (err) return res.send("Error fetching classes: " + err.message);

        // Clases en las que el estudiante ya está inscrito
        const enrolledSql = "SELECT schedule_id FROM enrollments WHERE student_id = ?";
        db.query(enrolledSql, [studentId], (err2, enrolledRows) => {
            if (err2) return res.send("Error fetching enrolled classes");

            const enrolledScheduleIds = enrolledRows.map(r => r.schedule_id);
            const message = req.session.message || null;
            delete req.session.message;

            res.render('students', {
                first_name: req.session.first_name,
                classes,
                enrolledScheduleIds,
                message
            });
        });
    });
});
//inscribirse a la clase
app.post('/students/enroll/:scheduleId', isLoggedIn, isStudent, (req, res) => {
    const { scheduleId } = req.params;
    const studentId = req.session.userId;

    const checkSql = "SELECT * FROM enrollments WHERE student_id = ? AND schedule_id = ?";
    db.query(checkSql, [studentId, scheduleId], (err, results) => {
        if (err) return res.send("Error checking enrollment");

        if (results.length > 0) {
            req.session.message = "⚠️ You are already enrolled in this class schedule.";
            return res.redirect('/students');
        }

        const insertSql = "INSERT INTO enrollments (student_id, schedule_id, enrollment_date) VALUES (?, ?, NOW())";
        db.query(insertSql, [studentId, scheduleId], (err2) => {
            if (err2) {
                req.session.message = "❌ Error enrolling in class.";
                return res.redirect('/students');
            }

            req.session.message = "✅ Successfully enrolled!";
            res.redirect('/students');
        });
    });
});





/* ==========================
   DASHBOARD INSTRUCTOR
========================== */
app.get('/instructor', isLoggedIn, isInstructor, (req, res) => {
    const instructorId = req.session.userId;

    // Traer todas las clases del instructor y sus schedules
    const classesSql = `
    SELECT 
        cs.id AS schedule_id, 
        cs.day_of_week, 
        cs.start_time, 
        cs.end_time, 
        cs.start_date, 
        cs.end_date, 
        cs.capacity, 
        cs.status AS schedule_status,
        c.id AS class_id, 
        c.class_name, 
        c.description
    FROM class_schedules cs
    JOIN classes c ON cs.class_id = c.id
    WHERE cs.instructor_id = ?
    ORDER BY c.class_name, cs.day_of_week, cs.start_time
`;


    db.query(classesSql, [instructorId], (err, schedules) => {
        if (err) return res.send("Error fetching classes: " + err.message);

        if (schedules.length === 0) {
            return res.render('instructor', { first_name: req.session.first_name, schedules: [] });
        }

        const scheduleIds = schedules.map(s => s.schedule_id);

        const enrollmentsSql = `
            SELECT e.schedule_id, u.first_name, u.last_name, u.email
            FROM enrollments e
            JOIN users u ON e.student_id = u.id
            WHERE e.schedule_id IN (?)
        `;

        db.query(enrollmentsSql, [scheduleIds], (err2, enrollmentRows) => {
            if (err2) return res.send("Error fetching enrollments: " + err2.message);

            // Agregar alumnos a cada schedule
            schedules.forEach(s => {
                s.students = enrollmentRows.filter(e => e.schedule_id === s.schedule_id);
            });

            res.render('instructor', { first_name: req.session.first_name, schedules });
        });
    });
});



/* ==========================
   DASHBOARD ADMIN
========================== */
app.get('/admin', isLoggedIn, isAdmin, (req, res) => {
    const sqlClasses = `
        SELECT 
            c.id AS class_id,
            c.class_name,
            c.description,
            cs.id AS schedule_id,
            cs.day_of_week,
            DATE_FORMAT(cs.start_date, '%Y-%m-%d') AS start_date,
            DATE_FORMAT(cs.end_date, '%Y-%m-%d') AS end_date,
            TIME_FORMAT(cs.start_time, '%H:%i') AS start_time,
            TIME_FORMAT(cs.end_time, '%H:%i') AS end_time,
            cs.status AS schedule_status,
            u.first_name AS instructor_first,
            u.last_name AS instructor_last
        FROM classes c
        LEFT JOIN class_schedules cs ON cs.class_id = c.id
        LEFT JOIN users u ON cs.instructor_id = u.id
        ORDER BY c.class_name ASC, cs.day_of_week
    `;

    const sqlEnrollments = `
        SELECT 
            e.schedule_id, 
            u.first_name, 
            u.last_name, 
            u.email
        FROM enrollments e
        JOIN users u ON e.student_id = u.id
    `;

    db.query(sqlClasses, (err, classes) => {
        if (err) {
            console.error("❌ SQL error in sqlClasses:", err);
            return res.send("Error fetching classes: " + err.message);
        }

        db.query(sqlEnrollments, (err2, enrollments) => {
            if (err2) {
                console.error("❌ SQL error in sqlEnrollments:", err2);
                return res.send("Error fetching enrollments: " + err2.message);
            }

            // ✅ Relacionar inscripciones con el schedule correcto
            const classData = classes.map(c => ({
                ...c,
                students: enrollments.filter(e => e.schedule_id === c.schedule_id)
            }));

            res.render('admin', { first_name: req.session.first_name, classes: classData });
        });
    });
});




/* ==========================
   ADMIN: CREAR INSTRUCTOR
========================= */

// Ruta GET: mostrar formulario y lista de instructores
app.get('/admin/create-instructor', isLoggedIn, isAdmin, (req, res) => {
    const sql = `
        SELECT u.id AS instructor_id, u.first_name, u.last_name,
               GROUP_CONCAT(c.class_name SEPARATOR ', ') AS class_name
        FROM users u
        LEFT JOIN class_schedules cs ON u.id = cs.instructor_id
        LEFT JOIN classes c ON cs.class_id = c.id
        WHERE u.role = 'instructor'
        GROUP BY u.id
        ORDER BY u.first_name, u.last_name
    `;

    db.query(sql, (err, instructors) => {
        if (err) {
            console.error("❌ Error fetching instructors:", err.sqlMessage);
            return res.send("❌ Error fetching instructors");
        }

        res.render('admin/create-instructor', { instructors });
    });
});

// Ruta POST: crear nuevo instructor
app.post('/admin/create-instructor', isLoggedIn, isAdmin, async (req, res) => {
    const { first_name, last_name, email, username, password } = req.body;
    const hashedPassword = await bcrypt.hash(password, 10);

    const sql = `
        INSERT INTO users (first_name, last_name, email, username, password, role)
        VALUES (?, ?, ?, ?, ?, 'instructor')
    `;

    db.query(sql, [first_name, last_name, email, username, hashedPassword], (err) => {
        if (err) {
            console.error("Error creating instructor:", err);
            return res.send("❌ Error creating instructor");
        }

        // Redirige a la misma página para mostrar la lista actualizada
        res.redirect('/admin/create-instructor');
    });
});





// ==========================
// EDITAR HORARIO (SCHEDULE)
// ==========================
// GET: Página para gestionar y crear clases
app.get('/admin/create-class', isLoggedIn, isAdmin, (req, res) => {
    const sqlClasses = "SELECT id, class_name, description FROM classes ORDER BY class_name";
    const sqlInstructors = "SELECT id, first_name, last_name FROM users WHERE role='instructor' ORDER BY first_name";
    const sqlSchedules = `
        SELECT cs.id AS schedule_id, cs.class_id, cs.day_of_week, cs.start_time, cs.end_time, 
               cs.start_date, cs.end_date, cs.status, cs.capacity,
               c.class_name, c.description,
               u.id AS instructor_id, u.first_name AS instructor_first, u.last_name AS instructor_last
        FROM class_schedules cs
        JOIN classes c ON cs.class_id = c.id
        LEFT JOIN users u ON cs.instructor_id = u.id
        ORDER BY c.class_name, cs.day_of_week
    `;

    db.query(sqlClasses, (err, classes) => {
        if (err) return res.send("Error fetching classes: " + err.message);

        db.query(sqlInstructors, (err2, instructors) => {
            if (err2) return res.send("Error fetching instructors: " + err2.message);

            db.query(sqlSchedules, (err3, schedules) => {
                if (err3) return res.send("Error fetching schedules: " + err3.message);

                res.render('admin/create-class', { classes, instructors, schedules });
            });
        });
    });
});

// POST: Actualizar schedule existente
app.post('/admin/schedules/:scheduleId/edit', isLoggedIn, isAdmin, (req, res) => {
    const { scheduleId } = req.params;
    const { day_of_week, start_time, end_time, start_date, end_date, instructor_id, status, capacity } = req.body;

    const sql = `
        UPDATE class_schedules
        SET day_of_week=?, start_time=?, end_time=?, start_date=?, end_date=?, instructor_id=?, status=?, capacity=?
        WHERE id=?
    `;
    db.query(sql, [day_of_week, start_time, end_time, start_date, end_date, instructor_id, status, capacity, scheduleId], (err) => {
        if (err) return res.send("Error updating schedule: " + err.message);
        res.redirect('/admin/create-class');
    });
});

// POST: Crear nuevo schedule
app.post('/admin/create-class', isLoggedIn, isAdmin, (req, res) => {
    const { class_id, day_of_week, start_time, end_time, start_date, end_date, instructor_id, status, capacity } = req.body;

    const sql = `
        INSERT INTO class_schedules (class_id, day_of_week, start_time, end_time, start_date, end_date, instructor_id, status, capacity)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `;
    db.query(sql, [class_id, day_of_week, start_time, end_time, start_date, end_date, instructor_id, status, capacity], (err) => {
        if (err) return res.send("Error creating schedule: " + err.message);
        res.redirect('/admin/create-class');
    });
});

/* ==========================
   ADMIN: GESTIONAR INSCRIPCIONES
========================== */

// Mostrar todas las clases y sus schedules con alumnos
app.get('/admin/enrollments', isLoggedIn, isAdmin, (req, res) => {
    const sql = `
        SELECT cs.id AS schedule_id, cs.class_id, cs.day_of_week, cs.start_time, cs.end_time,
               c.class_name, c.description
        FROM class_schedules cs
        JOIN classes c ON cs.class_id = c.id
        ORDER BY c.class_name, cs.day_of_week, cs.start_time;
    `;

    db.query(sql, (err, schedules) => {
        if (err) {
            console.error("Error fetching schedules:", err);
            return res.status(500).send("Error fetching schedules");
        }

        if (schedules.length === 0) {
            const message = req.session.message || null;
            req.session.message = null;
            return res.render('admin/enrollments', { schedules: [], message });
        }

        let schedulesData = [];
        let processed = 0;

        schedules.forEach(schedule => {
            // Traer estudiantes inscritos
            const enrolledSql = `
                SELECT e.id AS enrollment_id, u.id AS student_id, u.first_name, u.last_name, u.email
                FROM enrollments e
                JOIN users u ON e.student_id = u.id
                WHERE e.schedule_id = ?
            `;

            // Traer estudiantes disponibles (no inscritos)
            const availableSql = `
                SELECT u.id AS student_id, u.first_name, u.last_name, u.email
                FROM users u
                WHERE u.role='student'
                AND NOT EXISTS (
                    SELECT 1 FROM enrollments e 
                    WHERE e.schedule_id = ? AND e.student_id = u.id
                )
            `;

            db.query(enrolledSql, [schedule.schedule_id], (err1, enrolledStudents) => {
                if (err1) return res.status(500).send("Error fetching enrolled students");

                db.query(availableSql, [schedule.schedule_id], (err2, availableStudents) => {
                    if (err2) return res.status(500).send("Error fetching available students");

                    schedulesData.push({
                        schedule_id: schedule.schedule_id,
                        class_id: schedule.class_id,
                        class_name: schedule.class_name,
                        description: schedule.description,
                        day_of_week: schedule.day_of_week,
                        start_time: schedule.start_time,
                        end_time: schedule.end_time,
                        students: enrolledStudents,
                        availableStudents
                    });

                    processed++;
                    if (processed === schedules.length) {
                        // Ordenar por nombre de clase antes de renderizar
                        schedulesData.sort((a, b) => a.class_name.localeCompare(b.class_name));
                        const message = req.session.message || null;
                        req.session.message = null;
                        res.render('admin/enrollments', { schedules: schedulesData, message });
                    }
                });
            });
        });
    });
});

// Agregar alumno a un schedule
app.post('/admin/enrollments/:scheduleId/add', isLoggedIn, isAdmin, (req, res) => {
    const { scheduleId } = req.params;
    const { student_id } = req.body;

    if (!student_id) {
        req.session.message = "❌ No student selected";
        return res.redirect('/admin/enrollments');
    }

    // Verificar que el schedule exista
    db.query("SELECT id FROM class_schedules WHERE id=?", [scheduleId], (err, scheduleResult) => {
        if (err || scheduleResult.length === 0) {
            req.session.message = "❌ Schedule not found";
            return res.redirect('/admin/enrollments');
        }

        // Verificar que el estudiante exista
        db.query("SELECT id FROM users WHERE id=? AND role='student'", [student_id], (err, studentResult) => {
            if (err || studentResult.length === 0) {
                req.session.message = "❌ Student not found";
                return res.redirect('/admin/enrollments');
            }

            // Verificar si ya está inscrito
            db.query("SELECT id FROM enrollments WHERE student_id=? AND schedule_id=?", 
            [student_id, scheduleId], (err, enrollExists) => {
                if (err) {
                    req.session.message = "❌ Error checking enrollment";
                    return res.redirect('/admin/enrollments');
                }

                if (enrollExists.length > 0) {
                    req.session.message = "❌ Student is already enrolled in this class";
                    return res.redirect('/admin/enrollments');
                }

                // Insertar la inscripción
                const insertSql = "INSERT INTO enrollments (student_id, schedule_id, enrollment_date) VALUES (?, ?, CURDATE())";
                db.query(insertSql, [student_id, scheduleId], (err) => {
                    if (err) {
                        console.error("Error adding student:", err);
                        req.session.message = "❌ Error adding student: " + err.message;
                        return res.redirect('/admin/enrollments');
                    }

                    req.session.message = "✅ Student added successfully!";
                    return res.redirect('/admin/enrollments');
                });
            });
        });
    });
});

// Eliminar alumno de un schedule
app.post('/admin/enrollments/:enrollmentId/delete', isLoggedIn, isAdmin, (req, res) => {
    const { enrollmentId } = req.params;

    const sql = "DELETE FROM enrollments WHERE id=?";
    db.query(sql, [enrollmentId], (err) => {
        if (err) {
            console.error("Error deleting enrollment:", err);
            req.session.message = "❌ Error removing student";
            return res.redirect('/admin/enrollments');
        }

        req.session.message = "✅ Student removed successfully!";
        res.redirect('/admin/enrollments');
    });
});




app.listen(8000, () => console.log('Node app is running on port 8000'));
