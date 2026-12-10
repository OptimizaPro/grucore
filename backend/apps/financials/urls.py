from django.urls import path
from . import views
from .receipt_files import serve_receipt_file

urlpatterns = [
    path('<int:project_pk>/expenses/', views.ExpenseListCreateView.as_view()),
    path('<int:project_pk>/expenses/<int:pk>/', views.ExpenseDetailView.as_view()),
    path('<int:project_pk>/expenses/<int:expense_pk>/approve/', views.ExpenseApproveView.as_view()),
    path('<int:project_pk>/invoices/', views.InvoiceListCreateView.as_view()),
    path('<int:project_pk>/invoices/<int:pk>/', views.InvoiceDetailView.as_view()),
    path('<int:project_pk>/invoices/<int:invoice_pk>/mark-paid/', views.InvoiceMarkPaidView.as_view()),
    path('<int:project_pk>/statement/', views.ProjectStatementView.as_view()),
    path('<int:project_pk>/payment-receipts/', views.PaymentReceiptListCreateView.as_view()),
    path('<int:project_pk>/payment-receipts/<int:pk>/review/', views.PaymentReceiptReviewView.as_view()),
    path('<int:project_pk>/payment-receipts/<int:pk>/file/', serve_receipt_file, name='payment-receipt-file'),
]
