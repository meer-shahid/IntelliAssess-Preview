import os
from pymongo import MongoClient

mongo_uri = os.environ.get('MONGODB_URI')
if not mongo_uri:
    raise RuntimeError('Set MONGODB_URI environment variable before running check_requests.py')
client = MongoClient(mongo_uri)
db = client.get_default_database()

print("Recent QuestionGenRequests:")
for r in db.questiongenrequests.find().sort('createdAt', -1).limit(6):
    req_id = r['_id']
    q_count = db.questions.count_documents({'genRequestId': req_id})
    print(f"ID: {req_id}")
    print(f"  Title: {r.get('assessmentTitle')}")
    print(f"  Class: {r.get('class')}, Subject: {r.get('subject')}")
    print(f"  Sections in Request: {r.get('sections')}")
    print(f"  generatedCount field: {r.get('generatedCount')}, Actual Qs in DB: {q_count}")
    
    # Check question types in DB
    mcqs = db.questions.count_documents({'genRequestId': req_id, 'questionType': 'mcq'})
    sa = db.questions.count_documents({'genRequestId': req_id, 'questionType': 'short_answer'})
    la = db.questions.count_documents({'genRequestId': req_id, 'questionType': 'long_answer'})
    print(f"  DB breakdown -> MCQ: {mcqs}, ShortAnswer: {sa}, LongAnswer: {la}")
    print("-" * 50)

