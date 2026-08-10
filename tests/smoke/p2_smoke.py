"""
P2 end-to-end smoke: authoring gate → student session → run → submit → results.

Run against a live dev stack (API on :4000, judge worker running).
Reads the reference solution from a file so no shell escaping can corrupt it.
"""
import base64
import io
import json
import pathlib
import sys
import time
import urllib.error
import urllib.request
import zipfile

API = 'http://localhost:4000/api/v1'
HERE = pathlib.Path(__file__).parent
PASSWORD = 'Invigil!2026'

passed = 0
failed = 0


def check(label, actual, expected):
    global passed, failed
    if actual == expected:
        print(f'  PASS  {label}')
        passed += 1
    else:
        print(f'  FAIL  {label}: got {actual!r}, want {expected!r}')
        failed += 1


def call(method, path, token=None, payload=None, timeout=180):
    headers = {}
    if token:
        headers['Authorization'] = f'Bearer {token}'
    # Only declare a JSON content-type when there is actually a body; Fastify
    # rejects an empty body that claims to be JSON.
    data = None
    if payload is not None:
        data = json.dumps(payload).encode()
        headers['Content-Type'] = 'application/json'
    req = urllib.request.Request(f'{API}{path}', data=data, method=method, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            body = r.read().decode()
            return r.status, (json.loads(body) if body else None)
    except urllib.error.HTTPError as e:
        body = e.read().decode()
        return e.code, (json.loads(body) if body else None)


def login(email):
    status, body = call('POST', '/auth/login', payload={'email': email, 'password': PASSWORD})
    assert status == 200, (status, body)
    return body['accessToken']


def zip_b64(cases):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, 'w') as z:
        for i, (inp, out) in enumerate(cases, start=1):
            z.writestr(f'{i:02d}.in', inp)
            z.writestr(f'{i:02d}.out', out)
    return base64.b64encode(buf.getvalue()).decode()


def poll_execution(token, execution_id, timeout_s=90):
    deadline = time.time() + timeout_s
    while time.time() < deadline:
        status, body = call('GET', f'/executions/{execution_id}', token)
        if status == 200 and body and not body.get('pending'):
            return body
        time.sleep(0.4)
    raise TimeoutError(f'execution {execution_id} did not finish')


def main():
    teacher = login('teacher@invigil.test')
    student_email = 'student1@invigil.test'
    reference = (HERE / 'reference_sum.c').read_text(encoding='utf-8')

    stamp = str(int(time.time()))
    print('\n== P2-01 course & enrolment ==')
    status, course = call('POST', '/courses', teacher, {
        'code': f'E2E-{stamp}', 'title': 'End-to-end Course', 'term': '2026-Autumn'})
    check('course created', status, 201)
    course_id = course['id']

    # The student must be enrolled or they cannot open a session.
    status, imported = call('POST', f'/courses/{course_id}/enrolments', teacher,
                            {'csv': f'{student_email},Tanvir Hasan,CSE-2026-001'})
    check('roster imported', status, 200)
    check('one student enrolled', imported['enrolled'], 1)
    check('existing user not recreated', imported['created'], 0)

    print('\n== P2-02 exam ==')
    now = time.time()
    opens = time.strftime('%Y-%m-%dT%H:%M:%S.000Z', time.gmtime(now - 300))
    closes = time.strftime('%Y-%m-%dT%H:%M:%S.000Z', time.gmtime(now + 4 * 3600))
    status, exam = call('POST', '/exams', teacher, {
        'courseId': course_id, 'title': 'E2E Lab Test', 'opensAt': opens, 'closesAt': closes,
        'durationMinutes': 60, 'allowedLanguages': ['c', 'cpp'], 'resultVisibility': 'SAMPLE_CASES'})
    check('exam created as DRAFT', exam['state'], 'DRAFT')
    exam_id = exam['id']

    print('\n== P2-05 publish gate blocks an empty exam ==')
    status, _ = call('POST', f'/exams/{exam_id}/state', teacher, {'state': 'PUBLISHED'})
    check('publish refused (422)', status, 422)

    print('\n== P2-03/04 problem, reference, test cases ==')
    status, problem = call('POST', f'/exams/{exam_id}/problems', teacher, {
        'title': 'Sum of Two Numbers',
        'statementMarkdown': 'Read two integers and print their sum.',
        'difficulty': 'EASY', 'maxScore': 20})
    check('problem created', status, 201)
    problem_id = problem['id']

    status, _ = call('POST', f'/problems/{problem_id}/reference-solution', teacher,
                     {'language': 'c', 'source': reference})
    check('reference stored', status, 200)

    bad = [('1 2\n', '3\n'), ('10 20\n', '30\n'), ('5 7\n', '99\n'), ('0 0\n', '0\n')]
    status, body = call('POST', f'/problems/{problem_id}/test-cases', teacher,
                        {'zipBase64': zip_b64(bad), 'sampleCount': 1})
    check('bad test set refused (422)', status, 422)
    if status == 422:
        check('refused because reference failed', body['code'], 'TESTCASE_REFERENCE_FAILED')
        check('names the failing case', body['details']['failedCases'], [2])

    good = [('1 2\n', '3\n'), ('10 20\n', '30\n'), ('5 7\n', '12\n'),
            ('0 0\n', '0\n'), ('-5 5\n', '0\n')]
    status, stored = call('POST', f'/problems/{problem_id}/test-cases', teacher,
                          {'zipBase64': zip_b64(good), 'sampleCount': 1})
    check('good test set accepted', status, 200)
    if status == 200:
        check('five cases stored', stored['total'], 5)
        check('reference verified AC', stored['referenceVerdict'], 'AC')

    print('\n== P2-05 publish now succeeds ==')
    status, gate = call('GET', f'/exams/{exam_id}/publish-gate', teacher)
    check('gate green', gate['canPublish'], True)
    status, published = call('POST', f'/exams/{exam_id}/state', teacher, {'state': 'PUBLISHED'})
    check('exam published', published['state'], 'PUBLISHED')

    print('\n== P2-06 session & server-authoritative timer ==')
    student = login(student_email)
    status, session = call('POST', f'/exams/{exam_id}/session', student)
    check('session opened', status, 200)
    session_id = session['id']

    start_body = {
        'preflight': {
            'checks': [{'id': 'single_display', 'label': 'One display', 'passed': True,
                        'blocking': True}],
            'capabilities': {
                'userAgent': 'smoke', 'platform': 'test', 'screens': 1, 'devicePixelRatio': 1,
                'viewport': {'width': 1920, 'height': 1080}, 'fullscreenSupported': True,
                'keyboardLockSupported': True, 'screenDetailsSupported': True,
                'compressionStreamSupported': True, 'indexedDbAvailable': True,
                'clockSkewMs': 0}},
        'consent': {'accepted': True, 'policyVersion': '1.0'}}

    status, started = call('POST', f'/sessions/{session_id}/start', student, start_body)
    check('session started', started['state'], 'ACTIVE')
    first_ends_at = started['endsAt']

    # Idempotency is the whole point of P2-06: a double-click must not extend.
    status, restarted = call('POST', f'/sessions/{session_id}/start', student, start_body)
    check('start is idempotent (endsAt unchanged)', restarted['endsAt'], first_ends_at)
    check('remaining time is server-computed', started['remainingMs'] > 0, True)

    print('\n== P2-09 drafts ==')
    status, draft = call('PUT', f'/sessions/{session_id}/drafts/{problem_id}', student,
                         {'language': 'c', 'source': 'int main(){}', 'version': 1})
    check('draft saved', status, 200)
    status, stale = call('PUT', f'/sessions/{session_id}/drafts/{problem_id}', student,
                         {'language': 'c', 'source': 'STALE TAB', 'version': 0})
    check('stale draft version rejected (409)', stale['code'] if status != 200 else None, 'CONFLICT')

    print('\n== P2-10 run (sample cases only) ==')
    status, run = call('POST', '/executions', student, {
        'sessionId': session_id, 'problemId': problem_id, 'language': 'c',
        'source': reference, 'mode': 'run'})
    check('run accepted (202)', status, 202)

    # P1-11: a second Run pressed immediately must be refused. Check this
    # before polling — the cooldown is 3 s and polling outlasts it.
    status, flood = call('POST', '/executions', student, {
        'sessionId': session_id, 'problemId': problem_id, 'language': 'c',
        'source': reference, 'mode': 'run'})
    check('back-to-back run refused (429)', status, 429)
    check('refused for a friendly reason', flood['code'] in ('EXEC_COOLDOWN', 'EXEC_IN_FLIGHT'),
          True)

    result = poll_execution(student, run['executionId'])
    check('run verdict AC', result['verdict'], 'AC')
    check('run saw only the sample case', result['casesTotal'], 1)

    print('\n== P2-11 submit (all cases) ==')
    time.sleep(3.2)
    status, sub = call('POST', '/executions', student, {
        'sessionId': session_id, 'problemId': problem_id, 'language': 'c',
        'source': reference, 'mode': 'submit'})
    check('submit accepted (202)', status, 202)
    submit_result = poll_execution(student, sub['executionId'])
    check('submit verdict AC', submit_result['verdict'], 'AC')
    check('submit ran every case', submit_result['casesTotal'], 5)

    status, submission = call('POST', f'/sessions/{session_id}/submissions', student, {
        'problemId': problem_id, 'language': 'c', 'source': reference,
        'executionId': sub['executionId']})
    check('submission recorded', status, 201)
    check('full marks awarded', submission['score'], 20)

    print('\n== P2-11 final submit ==')
    status, final = call('POST', f'/sessions/{session_id}/final-submit', student)
    check('session submitted', final['state'], 'SUBMITTED')
    status, after = call('POST', '/executions', student, {
        'sessionId': session_id, 'problemId': problem_id, 'language': 'c',
        'source': reference, 'mode': 'run'})
    check('run after final submit refused', after['code'], 'SESSION_ALREADY_SUBMITTED')

    print('\n== P2-12 regrade reproduces the same score ==')
    status, regrade = call('POST', f'/sessions/{session_id}/regrade', teacher)
    check('regrade ran', status, 200)
    check('no score changed', regrade['changed'], 0)
    check('total unchanged', regrade['total'], 20)

    print('\n== P2-13 results honour result_visibility ==')
    status, results = call('GET', f'/student/sessions/{session_id}/results', student)
    check('results released', results['released'], True)
    check('total score', results['totalScore'], 20)
    problem_result = results['problems'][0]
    check('verdict shown', problem_result['verdict'], 'AC')
    check('SAMPLE_CASES hides hidden-case output', len(problem_result['cases']), 1)

    print(f'\n{passed} passed, {failed} failed')
    return 1 if failed else 0


if __name__ == '__main__':
    sys.exit(main())
