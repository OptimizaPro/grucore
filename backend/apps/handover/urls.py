from django.urls import path

from . import views

urlpatterns = [
    path('<int:project_pk>/handover/', views.HandoverView.as_view()),
    path('<int:project_pk>/handover/ready/', views.HandoverReadyView.as_view()),
    path('<int:project_pk>/handover/sign/', views.HandoverSignView.as_view()),
    path('<int:project_pk>/handover/pdf/', views.HandoverPDFView.as_view()),
    path('<int:project_pk>/handover/punch/', views.ClientPunchReportView.as_view()),
    path('<int:project_pk>/warranty-claims/', views.WarrantyClaimListCreateView.as_view()),
    path('<int:project_pk>/warranty-claims/<int:pk>/', views.WarrantyClaimDetailView.as_view()),
    path('<int:project_pk>/feedback/', views.FeedbackView.as_view()),
    path('<int:project_pk>/referrals/', views.ReferralCreateView.as_view()),
]
